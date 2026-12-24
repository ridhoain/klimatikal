/* Methods and data page: language switch only. The page holds both languages; CSS hides the other one.
   Same rule as the map: a saved choice (kl-lang) wins, else Indonesian if the browser language is Indonesian. */
(function () {
  "use strict";
  const root = document.documentElement;
  let lang = "en";
  try {
    const s = localStorage.getItem("kl-lang");
    if (s === "id" || s === "en") lang = s;
    else if ((navigator.language || "").toLowerCase().startsWith("id")) lang = "id";
  } catch (e) { /* storage blocked */ }
  const btn = document.getElementById("lang");
  function apply() {
    root.dataset.lang = lang;
    root.lang = lang;
    btn.textContent = lang === "en" ? "Bahasa Indonesia" : "English";
    document.title = lang === "en" ? "Methods and data · Seasonal outlook (preview) · Klimatikal" : "Metode dan data · Prakiraan musiman (pratinjau) · Klimatikal";
  }
  btn.addEventListener("click", () => {
    lang = lang === "en" ? "id" : "en";
    try { localStorage.setItem("kl-lang", lang); } catch (e) { /* storage blocked */ }
    apply();
  });
  apply();
})();
