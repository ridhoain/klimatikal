/* Services page scoping intake: ten questions become a brief that the consultation form picks up.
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

  var T = ID ? {
    subject: "Konsultasi prakiraan",
    head: "Jawaban dari halaman Layanan:",
    place: "1. Lokasi dan skala", horizon: "2. Jangka waktu", vars: "3. Kondisi yang berpengaruh", decision: "4. Keputusan",
    start: "Titik awal yang mungkin", none: "(belum diisi)", missing: "Lengkapi dulu: ",
    warning: "5. Waktu peringatan yang dibutuhkan", months: "6. Bulan keputusan", trigger: "7. Pemicu",
    mistake: "8. Kesalahan yang lebih merugikan", practice: "9. Cara sekarang", record: "catatan prakiraan atau keputusan lalu",
    data: "10. Data yang dimiliki",
    need: { place: "lokasi", horizon: "jangka waktu", vars: "kondisi cuaca atau iklim", decision: "jenis keputusan",
      warning: "seberapa jauh sebelumnya Anda harus tahu", mistake: "kesalahan yang lebih merugikan", practice: "yang Anda pakai sekarang" },
    nostore: "Browser Anda tidak mengizinkan penyimpanan sementara. Salin ringkasan di atas ke formulir konsultasi."
  } : {
    subject: "Forecast consultation",
    head: "Answers from the Services page:",
    place: "1. Place and scale", horizon: "2. Planning horizon", vars: "3. Conditions that matter", decision: "4. Decision",
    start: "A likely starting point", none: "(not answered)", missing: "Please answer first: ",
    warning: "5. Warning time needed", months: "6. Decision months", trigger: "7. Trigger",
    mistake: "8. Costlier mistake", practice: "9. Current practice", record: "record of past forecasts or decisions",
    data: "10. Data held",
    need: { place: "the place", horizon: "the planning horizon", vars: "the weather or climate conditions", decision: "the type of decision",
      warning: "how far ahead you must know", mistake: "which mistake costs more", practice: "what you use now" },
    nostore: "Your browser does not allow temporary storage. Copy the brief above into the consultation form."
  };

  // A first pointer only: which forecast family usually fits the horizon. Our own scored skill is
  // rainfall over Java (short range and SEAS5), so anywhere else the text says it must be checked first.
  var START = ID ? {
    days: "Prakiraan jangka pendek dan menengah (ECMWF IFS, AIFS dan ansambel IFS ENS), sampai sekitar 15 hari. Skor kami sendiri mencakup total hujan dasarian di Jawa dengan lead 0 sampai 5 hari.",
    weeks: "Prakiraan subseasonal (2 sampai 6 minggu). Keandalannya di Indonesia belum kami nilai sendiri.",
    season: "Prakiraan musiman ECMWF SEAS5. Di Jawa, keandalannya paling jelas pada bulan pertama dan untuk awal Juni sampai Oktober.",
    years: "Klimatologi historis dan, bila perlu, proyeksi iklim. Ini bukan prakiraan.",
    after: "Analisis hujan yang teramati (CHIRPS) dibandingkan dengan klimatologi 1991-2020.",
    far: "Lebih dari sekitar tiga bulan ke depan, prakiraan hujan musiman di Jawa menunjukkan keandalan yang kecil dalam skor kami sendiri."
  } : {
    days: "Short and medium-range forecasts (ECMWF IFS, AIFS and the IFS ENS ensemble), up to about 15 days. Our own scores cover ten-day rainfall totals over Java at leads of 0 to 5 days.",
    weeks: "Sub-seasonal forecasts (2 to 6 weeks). We have not yet scored their reliability over Indonesia ourselves.",
    season: "The ECMWF SEAS5 seasonal forecast. Over Java its reliability is clearest in the first month and for June to October starts.",
    years: "Historical climatology and, if needed, climate projections. These are not forecasts.",
    after: "An analysis of observed rainfall (CHIRPS) against the 1991-2020 climatology.",
    far: "Beyond about three months ahead, seasonal rainfall forecasts over Java show little skill in our own scores."
  };
  // The warning time the client needs picks the forecast family before the planning horizon does.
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
      place: val("place"), scale: picked("scale"), horizon: picked("horizon"), timing: picked("timing"),
      vars: pickedAll("vars"), other: val("other"), decision: picked("decision"), detail: val("detail"),
      warning: picked("warning"), months: pickedAll("months"), trigger: val("trigger"), mistake: picked("mistake"),
      practice: picked("practice"), record: picked("record"), data: pickedAll("data")
    };
    if (form.querySelector('input[name="months"][value="all"]:checked')) a.months = [labelOf(form.querySelector('input[name="months"][value="all"]'))];
    if (a.other) a.vars = a.vars.concat(a.other);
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
    return parts.join(" ");
  }

  function brief(a) {
    var n = T.none;
    var place = [a.place, a.scale && a.scale.text].filter(Boolean).join(", ") || n;
    var horizon = [a.horizon && a.horizon.text, a.timing && a.timing.text].filter(Boolean).join("; ") || n;
    var decision = [a.decision && a.decision.text, a.detail].filter(Boolean).join(": ") || n;
    var lines = [T.head, T.place + ": " + place, T.horizon + ": " + horizon,
      T.vars + ": " + (a.vars.length ? a.vars.join(", ") : n), T.decision + ": " + decision,
      T.warning + ": " + (a.warning ? a.warning.text : n),
      T.months + ": " + (a.months.length ? a.months.join(", ") : n),
      T.trigger + ": " + (a.trigger || n),
      T.mistake + ": " + (a.mistake ? a.mistake.text : n),
      T.practice + ": " + (a.practice ? a.practice.text : n) + (a.record ? " (" + T.record + ": " + a.record.text + ")" : ""),
      T.data + ": " + (a.data.length ? a.data.join(", ") : n)];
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
    if (!a.place) miss.push(T.need.place);
    if (!a.horizon) miss.push(T.need.horizon);
    if (!a.vars.length) miss.push(T.need.vars);
    if (!a.decision) miss.push(T.need.decision);
    if (!a.warning) miss.push(T.need.warning);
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
