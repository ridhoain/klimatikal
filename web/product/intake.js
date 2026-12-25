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

  // Brief line labels follow the question numbers on the page.
  var T = ID ? {
    subject: "Konsultasi prakiraan",
    head: "Jawaban dari halaman Layanan:",
    sector: "1. Sektor", decision: "2. Keputusan", place: "3. Lokasi dan skala", horizon: "4. Jangka waktu",
    warning: "5. Waktu tunggu yang dibutuhkan", months: "6. Bulan keputusan", vars: "7. Kondisi yang berpengaruh",
    trigger: "8. Ambang", mistake: "9. Kesalahan yang lebih merugikan", practice: "10. Yang diandalkan saat ini",
    record: "catatan prakiraan atau keputusan sebelumnya", data: "11. Data yang dapat dibagikan",
    start: "Titik awal indikatif", none: "(belum diisi)", missing: "Lengkapi dulu: ",
    need: { sector: "sektor", decision: "keputusan yang dipengaruhi cuaca", place: "lokasi", horizon: "jangka waktu",
      warning: "waktu tunggu", vars: "kondisi cuaca atau iklim", mistake: "kesalahan yang lebih merugikan",
      practice: "yang Anda andalkan saat ini" },
    nostore: "Browser Anda tidak mengizinkan penyimpanan sementara. Salin ringkasan di atas ke formulir konsultasi."
  } : {
    subject: "Forecast consultation",
    head: "Answers from the Services page:",
    sector: "1. Sector", decision: "2. Decisions", place: "3. Place and scale", horizon: "4. Planning horizon",
    warning: "5. Lead time needed", months: "6. Decision months", vars: "7. Conditions that matter",
    trigger: "8. Threshold", mistake: "9. Costlier mistake", practice: "10. Relied on today",
    record: "records of past forecasts or decisions", data: "11. Data to share",
    start: "Indicative starting point", none: "(not answered)", missing: "Please answer first: ",
    need: { sector: "your sector", decision: "the decisions weather affects", place: "the place", horizon: "how far ahead you plan",
      warning: "the lead time you need", vars: "the weather or climate conditions", mistake: "which mistake costs more",
      practice: "what you rely on today" },
    nostore: "Your browser does not allow temporary storage. Copy the brief above into the consultation form."
  };

  // A first pointer only: which forecast family usually fits. Our own scored skill is rainfall over
  // Java (short range and SEAS5), so anywhere else the text says it must be checked first.
  var START = ID ? {
    days: "Prakiraan jangka pendek dan menengah (ECMWF IFS, AIFS dan ansambel IFS ENS), sampai sekitar 15 hari. Skor kami sendiri mencakup total hujan dasarian di Jawa dengan lead 0 sampai 5 hari.",
    weeks: "Prakiraan subseasonal (2 sampai 6 minggu). Keandalannya di Indonesia belum kami nilai sendiri.",
    season: "Prakiraan musiman ECMWF SEAS5. Di Jawa, keandalannya paling jelas pada bulan pertama dan untuk awal Juni sampai Oktober.",
    years: "Klimatologi historis dan, bila perlu, proyeksi iklim. Ini bukan prakiraan.",
    after: "Analisis hujan yang teramati (CHIRPS) dibandingkan dengan klimatologi 1991-2020.",
    far: "Lebih dari sekitar tiga bulan ke depan, prakiraan hujan musiman di Jawa menunjukkan keandalan yang kecil dalam skor kami sendiri.",
    check: "Untuk panas, angin, badai petir, kabut dan gas vulkanik kami belum memiliki skor keandalan sendiri, sehingga studi kelayakan akan memeriksa keandalannya terlebih dahulu."
  } : {
    days: "Short and medium-range forecasts (ECMWF IFS, AIFS and the IFS ENS ensemble), up to about 15 days. Our own scores cover ten-day rainfall totals over Java at leads of 0 to 5 days.",
    weeks: "Sub-seasonal forecasts (2 to 6 weeks). We have not yet scored their reliability over Indonesia ourselves.",
    season: "The ECMWF SEAS5 seasonal forecast. Over Java its reliability is clearest in the first month and for June to October starts.",
    years: "Historical climatology and, if needed, climate projections. These are not forecasts.",
    after: "An analysis of observed rainfall (CHIRPS) against the 1991-2020 climatology.",
    far: "Beyond about three months ahead, seasonal rainfall forecasts over Java show little skill in our own scores.",
    check: "For heat, wind, thunderstorms, fog and volcanic gas we have no skill scores of our own yet, so the feasibility study would check reliability first."
  };
  // Conditions with no skill scores of our own yet start at Gate A as "check first" (product playbook).
  var CHECK_FIRST = ["heat", "wind", "storm", "fog", "volcanic"];
  // The notice the client needs picks the forecast family before the planning horizon does.
  var BY_WARNING = { lt1w: "days", w1_2: "days", w3_6: "weeks", m1_3: "season", gt3m: "season" };

  function labelOf(input) {
    var l = input.closest("label");
    return l ? l.textContent.replace(/\s+/g, " ").trim() : input.value;
  }
  function picked(name) {
    var el = form.querySelector('input[name="' + name + '"]:checked');
    return el ? { value: el.value, text: labelOf(el) } : null;
  }
  function pickedAll(name) {
    return Array.prototype.map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), labelOf);
  }
  function val(name) { return (form.elements[name].value || "").trim(); }

  function read() {
    var a = {
      sector: picked("sector"), sectorText: val("sectorText"), decision: pickedAll("decision"), detail: val("detail"),
      place: val("place"), scale: picked("scale"), horizon: picked("horizon"), timing: picked("timing"),
      warning: picked("warning"), months: pickedAll("months"), vars: pickedAll("vars"), other: val("other"),
      trigger: val("trigger"), mistake: picked("mistake"), practice: picked("practice"), record: picked("record"),
      data: pickedAll("data"),
      varKeys: Array.prototype.map.call(form.querySelectorAll('input[name="vars"]:checked'), function (el) { return el.value; })
    };
    if (a.other) a.vars = a.vars.concat(a.other);
    var all = form.querySelector('input[name="months"][value="all"]');
    if (all && all.checked) a.months = [labelOf(all)];
    return a;
  }

  function startOf(a) {
    var parts = [];
    if (a.timing && a.timing.value !== "before") parts.push(START.after);
    if (!a.timing || a.timing.value !== "after") {
      var w = a.warning && BY_WARNING[a.warning.value];
      var fam = a.horizon && a.horizon.value === "years" ? "years" : w || (a.horizon && a.horizon.value);
      if (fam) parts.push(START[fam]);
      if (fam !== "years" && a.warning && a.warning.value === "gt3m") parts.push(START.far);
    }
    if (a.varKeys.some(function (k) { return CHECK_FIRST.indexOf(k) >= 0; })) parts.push(START.check);
    return parts.join(" ");
  }

  function join(list, sep) { return list.filter(Boolean).join(sep) || T.none; }

  function brief(a) {
    var lines = [T.head,
      T.sector + ": " + join([a.sector && a.sector.text, a.sectorText], ", "),
      T.decision + ": " + join([a.decision.join("; "), a.detail], ". "),
      T.place + ": " + join([a.place, a.scale && a.scale.text], ", "),
      T.horizon + ": " + join([a.horizon && a.horizon.text, a.timing && a.timing.text], "; "),
      T.warning + ": " + join([a.warning && a.warning.text], ""),
      T.months + ": " + join(a.months, ", "),
      T.vars + ": " + join(a.vars, ", "),
      T.trigger + ": " + join([a.trigger], ""),
      T.mistake + ": " + join([a.mistake && a.mistake.text], ""),
      T.practice + ": " + join([a.practice && a.practice.text], "") + (a.record ? " (" + T.record + ": " + a.record.text + ")" : ""),
      T.data + ": " + join(a.data, ", ")];
    var s = startOf(a);
    if (s) lines.push("", T.start + ": " + s);
    return lines.join("\n");
  }

  function subject(a) {
    var where = a.place ? " · " + a.place : "";
    return (T.subject + where).slice(0, 150);
  }

  function refresh() {
    var a = read(), s = startOf(a);
    briefEl.textContent = brief(a);
    startBox.hidden = !s;
    startText.textContent = s;
    if (status.className.indexOf("bad") >= 0) { status.textContent = ""; status.className = "cstatus"; }
  }

  form.addEventListener("input", refresh);
  form.addEventListener("change", refresh);
  refresh();

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var a = read(), miss = [];
    if (!a.sector && !a.sectorText) miss.push(T.need.sector);
    if (!a.decision.length) miss.push(T.need.decision);
    if (!a.place) miss.push(T.need.place);
    if (!a.horizon) miss.push(T.need.horizon);
    if (!a.warning) miss.push(T.need.warning);
    if (!a.vars.length) miss.push(T.need.vars);
    if (!a.mistake) miss.push(T.need.mistake);
    if (!a.practice) miss.push(T.need.practice);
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
