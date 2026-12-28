// Runs in the page head, before the map's own scripts have arrived: starts the small files the map asks for
// first, side by side, so a slow connection waits for them once and not one after the other. map.js picks each
// answer up in fetchJSON (once; a later request for the same address goes to the network). A failed early
// request is simply made again there. The address rules must match DATA and MODEL_BASE at the top of map.js.
(() => {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const data = new URLSearchParams(location.search).get("data") || (local ? "./data" : "https://data.klimatikal.com");
  const aifs = new URLSearchParams(location.hash.slice(1)).get("model") === "aifs";
  const base = aifs ? `${data}/aifs` : data;
  const early = window.klimatikalEarly = new Map();
  const get = (url) => {
    const p = fetch(url, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${r.status} for ${url}`); return r.json(); });
    p.catch(() => {});                 // reported, if it matters, by the request map.js makes instead
    early.set(url, p);
    return p;
  };
  get(`${base}/latest.json`).then((l) => get(`${base}/${l.manifest}`)).catch(() => {});
  get(`${data}/olr/manifest.json`);
  if (!aifs) get(`${data}/ens/latest.json`).then((l) => get(`${data}/ens/${l.meta}`)).catch(() => {});
})();
