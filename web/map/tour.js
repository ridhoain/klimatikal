// The map's first-visit guide: a welcome card, six steps that outline the real controls, and one tip the
// first time each preset is opened. The "?" button starts the steps again. Plan: docs/map-onboarding-plan.md
// (kept outside this repo). It never changes the layer, preset, model or time.

export const KEY = "klimatikal.tour";
const VERSION = 1;
// A link that asks for something specific: its reader came for that, so the welcome card waits behind a dot.
const DEEP = ["preset", "mt", "ha", "ra", "meteo"];
const ENTRY = typeof location === "undefined" ? "" : location.hash;   // read before the map rewrites the address
const PHONE = "(max-width: 720px)";

export function readState(storage) {
  try {
    const s = JSON.parse(storage.getItem(KEY));
    if (s && s.v === VERSION) return { v: VERSION, done: !!s.done, tipsOff: !!s.tipsOff, tips: Array.isArray(s.tips) ? s.tips : [] };
  } catch { /* nothing saved, blocked or unreadable: a first visit */ }
  return { v: VERSION, done: false, tipsOff: false, tips: [] };
}

export function writeState(storage, state) {
  try { storage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: ask again next visit */ }
}

// "card" shows the welcome card, "dot" only marks the "?" button, "tour" starts the steps, "none" does nothing.
export function entryMode(state, hash, search) {
  const forced = new URLSearchParams(search).get("tour");
  if (forced === "0") return "none";
  if (forced === "1") return "tour";
  if (state.done) return "none";
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  return DEEP.some((k) => h.has(k)) ? "dot" : "card";
}

export function tipDue(state, preset) {
  return !!(TIPS[preset] && state.done && !state.tipsOff && !state.tips.includes(preset));
}

// A tip's text: sentences whose switch the run or model lacks are left out, and "click" becomes "tap" on touch.
export function tipText(preset, lang, has, touch) {
  const L = lang === "id" ? "id" : "en";
  const text = TIPS[preset].text.filter((s) => !s.needs || has(s.needs)).map((s) => s[L]).join(" ");
  if (!touch) return text;
  return L === "id" ? text.replace(/Klik/g, "Ketuk").replace(/klik/g, "ketuk") : text.replace(/Click/g, "Tap").replace(/click/g, "tap");
}

// Where a card goes: the first spot that covers none of the outlined controls. Rects are {left, top, right, bottom}.
export function placeCard(card, rects, view, phone) {
  const M = 8, GAP = 14;
  const clampX = (x) => Math.max(M, Math.min(view.width - card.width - M, x));
  const clampY = (y) => Math.max(M, Math.min(view.height - card.height - M, y));
  const midX = clampX((view.width - card.width) / 2), midY = clampY((view.height - card.height) / 2);
  const spots = [];
  if (phone) spots.push([midX, view.height - card.height - M], [midX, M], [midX, midY]);
  else {
    const r = rects[0];
    if (r) spots.push([r.right + GAP, clampY(r.top)], [r.left - GAP - card.width, clampY(r.top)],
      [clampX(r.left), r.top - GAP - card.height], [clampX(r.left), r.bottom + GAP]);
    spots.push([midX, midY], [midX, M], [midX, view.height - card.height - M]);
  }
  const overlap = ([x, y]) => rects.reduce((sum, r) => sum +
    Math.max(0, Math.min(x + card.width, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + card.height, r.bottom) - Math.max(y, r.top)), 0);
  const inside = ([x, y]) => x >= 0 && y >= 0 && x + card.width <= view.width && y + card.height <= view.height;
  const fits = spots.filter(inside);
  const free = fits.find((s) => overlap(s) === 0);
  const [left, top] = free || fits.sort((a, b) => overlap(a) - overlap(b))[0] || [M, M];
  return { left, top };
}

const UI = {
  en: { welcome: "Find your way around the map", intro: "See wind, rain, heat and more for the days ahead. A short tour shows how.",
    start: "Show me around", skip: "Skip", back: "Back", next: "Next", done: "Done", close: "Close", got: "Got it",
    count: (i, n) => `Step ${i} of ${n}`, lang: "Language", help: "Map guide: take the tour again" },
  id: { welcome: "Kenali cara memakai peta", intro: "Lihat angin, hujan, panas dan lainnya untuk beberapa hari ke depan. Panduan singkat ini menunjukkan caranya.",
    start: "Tunjukkan caranya", skip: "Lewati", back: "Kembali", next: "Lanjut", done: "Selesai", close: "Tutup", got: "Mengerti",
    count: (i, n) => `Langkah ${i} dari ${n}`, lang: "Bahasa", help: "Panduan peta: buka lagi" },
};

// en and id: title, text, and the text on a touch screen where it differs.
export const STEPS = [
  { targets: ["#vars"], layers: true,
    en: ["Choose what to see", "Basic weather shows one thing at a time: wind, temperature, rain, cloud or pressure. The presets below answer one question each, such as how hot it feels or what the sky will be like tonight."],
    id: ["Pilih yang ingin dilihat", "Cuaca dasar menampilkan satu unsur: angin, suhu, hujan, awan atau tekanan. Preset di bawahnya menjawab satu pertanyaan, misalnya seberapa panas rasanya atau bagaimana langit malam ini."] },
  { targets: ["#presets .grp.obs", "#layers"], layers: true,
    en: ["Add observations and overlays", "Radar and satellite show what has been observed; the weather layers are forecasts. The bottom row switches terrain, wind streaks, grid, place names and tropical systems."],
    id: ["Tambahkan pengamatan dan overlay", "Radar dan satelit menampilkan hasil pengamatan; lapisan cuaca adalah prakiraan. Baris bawah mengatur medan, garis angin, garis koordinat, nama tempat dan sistem tropis."] },
  { targets: ["#time"],
    en: ["Move through time", "Drag the slider or press play. Switch between local time and UTC, or show day and night."],
    id: ["Jelajahi waktu prakiraan", "Geser penggeser atau tekan putar. Pilih waktu lokal atau UTC, atau tampilkan siang dan malam."] },
  { targets: ["#legend"],
    en: ["Read the colours", "The key shows what each colour means and its unit. Press \"i\" for how to read the current view."],
    id: ["Baca warnanya", "Kunci warna menunjukkan arti tiap warna dan satuannya. Tekan \"i\" untuk cara membaca tampilan ini."] },
  { targets: ["#readout", "[data-tour=meteo]"],
    en: ["Check a place", "Point at the map to read the value there. For the days ahead, press the chart button, then click a place.",
      "Tap the map to read the value there. For the days ahead, tap the chart button, then a place."],
    id: ["Periksa suatu tempat", "Arahkan kursor ke peta untuk membaca nilainya. Untuk beberapa hari ke depan, tekan tombol grafik lalu klik tempatnya.",
      "Ketuk peta untuk membaca nilainya. Untuk beberapa hari ke depan, ketuk tombol grafik lalu tempatnya."] },
  { targets: ["#modelbox", "#globebox", "#search"],
    en: ["Make it yours", "IFS and AIFS are two ECMWF forecast models; switching reloads the map. Search for a place, change the language or switch to a flat map. Press \"?\" to see this again."],
    id: ["Sesuaikan peta", "IFS dan AIFS adalah dua model prakiraan ECMWF; berganti model memuat ulang peta. Cari tempat, ganti bahasa atau beralih ke peta datar. Tekan \"?\" untuk membuka panduan ini lagi."] },
];

export const TIPS = {
  synoptic: { text: [
    { en: "The big picture: rain, pressure and wind.", id: "Gambaran besar: hujan, tekanan dan angin." },
    { needs: "synopticParts", en: "Click a rain system, front or low to open its panel and follow it through time. The switches turn fronts, storm energy and rain outlines on or off.",
      id: "Klik sistem hujan, front atau tekanan rendah untuk membuka panelnya dan mengikutinya dari waktu ke waktu. Tombol di sini menyalakan atau mematikan front, energi badai dan garis batas hujan." },
  ] },
  heat: { text: [
    { en: "How hot it feels outdoors.", id: "Seberapa panas rasanya di luar ruang." },
    { needs: "sunShadeUv", en: "Switch between sun and shade, or add UV.", id: "Pilih matahari atau teduh, atau tambahkan UV." },
    { en: "Click a heat area for its places and the days ahead. This is guidance, not a warning.",
      id: "Klik area panas untuk melihat tempat di dalamnya dan beberapa hari ke depan. Ini panduan, bukan peringatan." },
  ] },
  hike: { text: [
    { en: "Click a mountain marker, or search its name, for conditions on the summit over the coming days. This is guidance, not a warning.",
      id: "Klik penanda gunung, atau cari namanya, untuk melihat kondisi puncak beberapa hari ke depan. Ini panduan, bukan peringatan." },
  ] },
  astro: { text: [
    { en: "Dark areas are clear sky at night.", id: "Area gelap berarti langit malam cerah." },
    { needs: "astroOverlays", en: "Add light pollution or aurora, and move the time slider to pick your hour.", id: "Tambahkan polusi cahaya atau aurora, dan geser waktu untuk memilih jamnya." },
  ] },
  convection: { text: [
    { en: "Large waves that shift tropical rain over days to weeks. Here the time bar picks a day. Switch each wave on or off, and press Monitor for the diagram and explanations.",
      id: "Gelombang besar yang menggeser hujan tropis dalam hitungan hari hingga minggu. Di sini bilah waktu memilih hari. Nyalakan atau matikan tiap gelombang, dan tekan Pemantau untuk diagram dan penjelasannya." },
  ] },
};

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...kids);
  return n;
};

// `app` gives: lang(), setLang(id), layersOpen(), setLayers(open), has(key), preset().
export function initTour(app) {
  const help = document.getElementById("tour-help");
  if (!help) return null;
  let state = readState(storage());
  const save = () => writeState(storage(), state);
  const ui = (lang = app.lang()) => UI[lang === "id" ? "id" : "en"];
  const touch = () => matchMedia("(pointer: coarse)").matches;
  const phone = () => matchMedia(PHONE).matches;
  const track = (name, params) => window.klimatikalTrack && window.klimatikalTrack(name, params);
  let card = null;      // the welcome card or a preset tip: {node, kind, preset, paint}
  let tour = null;      // the open steps: {dialog, i, wasOpen}
  let ready = false;    // the first picture is drawn and the analytics banner answered
  let tipTimer = 0;

  function storage() { try { return window.localStorage; } catch { return null; } }

  const dot = (on) => help.classList.toggle("dot", on);
  const label = () => { help.setAttribute("aria-label", ui().help); help.title = ui().help; };

  function rectsOf(selectors) {
    const vars = document.getElementById("vars");
    return selectors.map((s) => document.querySelector(s)).filter(Boolean).map((n) => {
      const r = n.getBoundingClientRect();
      let { left, top, right, bottom } = r;
      if (vars && n !== vars && vars.contains(n)) {       // only the part the scrolling list shows
        const v = vars.getBoundingClientRect();
        top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom);
      }
      return { left, top, right, bottom };
    }).filter((r) => r.right - r.left > 1 && r.bottom - r.top > 1);
  }

  function place(node, rects) {
    const size = { width: node.offsetWidth, height: node.offsetHeight };
    const at = placeCard(size, rects, { width: innerWidth, height: innerHeight }, phone());
    node.style.left = `${at.left}px`;
    node.style.top = `${at.top}px`;
  }

  // ---- the welcome card and the preset tips (neither blocks the map) ----

  function closeCard() {
    if (card) card.node.remove();
    card = null;
  }

  function finishWelcome(how, lang) {
    closeCard();
    state.done = true;
    if (how === "skip") { state.tipsOff = true; track("tour_skip", { step: 0 }); }
    save();
    dot(false);
    if (lang && lang !== app.lang()) app.setLang(lang);
  }

  function welcome() {
    let lang = app.lang() === "id" || /^id\b/i.test(navigator.language) ? "id" : "en";
    if (new URLSearchParams(ENTRY.replace(/^#/, "")).get("hl") === "en") lang = "en";
    const node = el("section", { class: "tour-card tour-welcome", role: "region" });
    const paint = () => {
      const t = ui(lang);
      node.setAttribute("aria-label", t.welcome);
      node.lang = lang;
      const pick = (id) => el("button", { type: "button", class: "tour-lang", "aria-pressed": String(lang === id),
        onclick: () => { lang = id; paint(); node.querySelector('.tour-lang[aria-pressed="true"]').focus(); } }, id.toUpperCase());
      node.replaceChildren(
        el("h2", {}, t.welcome), el("p", {}, t.intro),
        el("div", { class: "tour-row" },
          el("button", { type: "button", class: "primary", onclick: () => { finishWelcome("start", lang); startTour(); } }, t.start),
          el("button", { type: "button", onclick: () => finishWelcome("skip", lang) }, t.skip),
          el("span", { class: "tour-langs", role: "group", "aria-label": t.lang }, pick("en"), pick("id"))));
    };
    paint();
    document.body.appendChild(node);
    card = { node, kind: "welcome", paint: () => {} };
  }

  function tip(preset) {
    const node = el("section", { class: "tour-card tour-tip", role: "region", "aria-live": "polite" });
    const paint = () => {
      const t = ui();
      const name = document.querySelector(`#presets button[data-preset="${preset}"] span`);
      node.setAttribute("aria-label", name ? name.textContent : t.help);
      node.replaceChildren(
        el("p", {}, tipText(preset, app.lang(), app.has, touch())),
        el("div", { class: "tour-row" }, el("button", { type: "button", class: "primary", onclick: closeCard }, t.got)));
      // Clear of the time bar and the colour key too: a tip often speaks about them.
      place(node, rectsOf([`#presets .grp[data-preset="${preset}"]`, "#time", "#legend"]));
    };
    document.body.appendChild(node);
    card = { node, kind: "tip", preset, paint };
    paint();
    state.tips.push(preset);
    save();
  }

  // Called whenever the preset may have changed.
  function preset() {
    const now = app.preset();
    if (card && card.kind === "tip" && card.preset !== now) closeCard();
    clearTimeout(tipTimer);
    if (!ready || !now) return;
    tipTimer = setTimeout(() => {       // a moment for the preset's switches to appear
      if (!tour && !card && app.preset() === now && tipDue(state, now)) tip(now);
    }, 900);
  }

  // ---- the six steps ----

  const shown = () => STEPS.filter((s) => s.layers || rectsOf(s.targets).length);

  function draw() {
    const { dialog, steps, i } = tour;
    const step = steps[i], t = ui(), lang = app.lang() === "id" ? "id" : "en";
    const [title, text, touchText] = step[lang];
    const node = dialog.querySelector(".tour-card");
    const vars = document.getElementById("vars");
    app.setLayers(step.layers ? true : tour.wasOpen);
    vars.style.maxHeight = "";
    const button = (name, cls, onclick) => el("button", { type: "button", class: cls, onclick }, name);
    const back = button(t.back, "", () => go(-1));
    back.disabled = i === 0;
    const next = button(i === steps.length - 1 ? t.done : t.next, "primary", () => go(1));
    node.replaceChildren(
      el("p", { class: "tour-count" }, t.count(i + 1, steps.length)),
      el("h2", { id: "tour-title" }, title),
      el("p", { id: "tour-text" }, (touch() && touchText) || text),
      el("div", { class: "tour-row" }, back, next, button(t.close, "quiet", () => endTour("skip"))));
    node.lang = lang;
    // A phone has no room beside the open list: the card takes the top and the list scrolls below it.
    if (step.layers && phone()) {
      const bottom = vars.getBoundingClientRect().bottom;
      vars.style.maxHeight = `${Math.max(160, bottom - node.offsetHeight - 24)}px`;
    }
    const target = document.querySelector(step.targets[0]);
    if (target && vars.contains(target)) vars.scrollTop = step.targets[0] === "#vars" ? 0 : vars.scrollHeight;
    outline();
    next.focus();
  }

  function outline() {
    if (!tour) return;
    const { dialog, steps, i } = tour;
    const rects = rectsOf(steps[i].targets);
    const box = (r) => { const p = 3; return `M${r.left - p} ${r.top - p}H${r.right + p}V${r.bottom + p}H${r.left - p}Z`; };
    dialog.querySelector(".tour-shade").setAttribute("d", `M0 0H${innerWidth}V${innerHeight}H0Z${rects.map(box).join("")}`);
    dialog.querySelector(".tour-ring").setAttribute("d", rects.map(box).join(""));
    place(dialog.querySelector(".tour-card"), rects);
  }

  function go(by) {
    const i = tour.i + by;
    if (i >= tour.steps.length) return endTour("done");
    tour.i = Math.max(0, i);
    draw();
  }

  function startTour() {
    if (tour) return;
    closeCard();
    const dialog = el("dialog", { class: "tour", "aria-labelledby": "tour-title", "aria-describedby": "tour-text" });
    dialog.innerHTML = '<svg aria-hidden="true"><path class="tour-shade" fill-rule="evenodd"/><path class="tour-ring"/></svg>';
    dialog.appendChild(el("div", { class: "tour-card" }));
    // Esc closes the steps and stops there, so a panel underneath stays open.
    dialog.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "/") e.stopPropagation(); });
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); endTour("skip"); });
    document.body.appendChild(dialog);
    const from = document.activeElement;
    tour = { dialog, i: 0, from, wasOpen: app.layersOpen(), steps: [] };
    dialog.showModal();
    tour.steps = shown();
    draw();
    track("tour_start");
  }

  function endTour(how) {
    if (!tour) return;
    const { dialog, i, from, wasOpen } = tour;
    tour = null;
    dialog.close();
    dialog.remove();
    document.getElementById("vars").style.maxHeight = "";
    app.setLayers(wasOpen);
    if (from && from.isConnected && from !== document.body) from.focus();
    state.done = true;
    state.tipsOff = how === "skip";
    save();
    dot(false);
    if (how === "done") { track("tour_done"); preset(); }
    else track("tour_skip", { step: i + 1 });
  }

  // ---- wiring ----

  help.onclick = () => { state.tips = []; state.tipsOff = false; save(); startTour(); };
  label();

  // Using anything else dismisses the welcome card; it keeps the tips, unlike "Skip".
  document.addEventListener("pointerdown", (e) => {
    if (card && card.kind === "welcome" && !e.target.closest(".tour-card, #kl-analytics-banner, #tour-help")) finishWelcome("used");
  }, true);
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !card || tour) return;
    e.stopPropagation();
    if (card.kind === "welcome") finishWelcome("skip"); else closeCard();
  }, true);
  const again = () => { if (tour) outline(); else if (card && card.kind === "tip") card.paint(); };
  window.addEventListener("resize", again);
  document.getElementById("vars").addEventListener("scroll", outline);

  function begin() {
    ready = true;
    const mode = entryMode(state, ENTRY, location.search);
    if (mode === "card") welcome();
    else if (mode === "tour") startTour();
    else if (mode === "dot") dot(true);
    else preset();
  }

  // Never over the loading or failure screen, nor beside the analytics question.
  const waiting = () => document.getElementById("boot") || document.getElementById("kl-analytics-banner");
  function whenClear() {
    if (!waiting()) return begin();
    const watch = new MutationObserver(() => {
      if (waiting()) return;
      watch.disconnect();
      begin();
    });
    watch.observe(document.body, { childList: true });
  }
  // After the deferred scripts, so the analytics banner is there to be waited for.
  if (document.readyState === "complete") whenClear(); else window.addEventListener("load", whenClear, { once: true });

  return {
    preset,
    relang() { label(); if (tour) draw(); else if (card) card.paint(); },
  };
}
