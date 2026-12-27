// Small text helpers: place-name matching, population labels and HTML escaping.
// Moved out of web/map.js unchanged (27 December 2026); map.js imports it.

// Names compare without case or accents, so "Yogyakarta" finds "Yogyakarta" and "Malaga" finds "Málaga".
export function normName(s) { return String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(); }
export const PLACE_CLASS = { 3: "City", 2: "Town", 1: "Village" };
export const PLACE_CLASS_ID = { city: 3, town: 2, village: 1 };
// Levenshtein distance, for spotting the same city spelled two ways ("pakalongan", "pekalongan").
export function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
export function fmtPop(p) { return p >= 1e6 ? `${(p / 1e6).toFixed(1)} M` : p >= 1e3 ? `${Math.round(p / 1e3)} k` : String(p); }

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
