// Following heavy-rain areas from one forecast step to the next (weather map, Synoptic overview). The areas come
// from heat-areas.js (touching cells at or above a level, whatever the field). Rain moves, so each area is first
// shifted by the wind it sits in, then matched by overlap, an idea taken from the FACTS storm tracker (Yin et al.
// 2022, doi 10.1029/2022JD037601). Unlike FACTS this works on 3- or 6-hourly model rain, not satellite cloud tops:
// no core, anvil or cirrus classes. Pure functions, tested in tests/rain-track.test.js.
(function (root) {
  "use strict";

  // The overlap needed, as a share of the smaller of the two areas (FACTS uses 10 % of the smaller core).
  const MIN_OVERLAP = 0.1;

  // The cells of an area moved by a wind (u east, v north, m/s) over `hours` (negative to go back in time), on a
  // global grid with row 0 at 90° N. One shift for the whole area, taken at its middle latitude; longitude wraps.
  function advect(cells, u, v, hours, W, H) {
    const res = 360 / W;
    let sy = 0;
    for (const n of cells) sy += Math.floor(n / W);
    const lat = 90 - (sy / cells.length) * res, cell = 111320 * res;
    const dx = Math.round((u * hours * 3600) / (cell * Math.max(0.2, Math.cos(lat * Math.PI / 180))));
    const dy = Math.round((-v * hours * 3600) / cell);
    return cells.map((n) => {
      const x = (((n % W) + dx) % W + W) % W, y = Math.max(0, Math.min(H - 1, Math.floor(n / W) + dy));
      return y * W + x;
    });
  }

  // The areas of another step (its `lab` and `areas` from HeatAreas.find) that the shifted cells land on or right
  // beside (one cell of slack, since one wind for a whole area is rough), best overlap first: [{ id, overlap }].
  function match(cells, lab, areas, W, H) {
    const count = new Map();
    for (const n of cells) {
      const x = n % W, y = (n - x) / W, seen = new Set();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = (x + dx + W) % W;
        if (yy < 0 || yy >= H) continue;
        const l = lab[yy * W + xx];
        if (l > 0 && !seen.has(l)) { seen.add(l); count.set(l, (count.get(l) || 0) + 1); }
      }
    }
    return [...count]
      .filter(([l, c]) => c >= MIN_OVERLAP * Math.min(cells.length, areas[l - 1].cells.length))
      .map(([id, overlap]) => ({ id, overlap }))
      .sort((p, q) => q.overlap - p.overlap || areas[q.id - 1].cells.length - areas[p.id - 1].cells.length);
  }

  // One step of a track. `from` is the area's step (a find() result) and `id` the area in it; `to` is the next step in
  // the direction walked and `hours` the signed time to it. `wind(cells)` gives the mean [u, v] over cells. Returns
  // null when nothing follows, else { id, branches, joined }: the main match, how many areas of `to` matched (more
  // than one: it splits going forward, or was several going back), and how many other areas of `from` have the same
  // main match (they merge into it going forward, or split from it going back).
  function step(from, id, to, hours, wind, W, H) {
    const a = from.areas[id - 1], [u, v] = wind(a.cells);
    const next = match(advect(a.cells, u, v, hours, W, H), to.lab, to.areas, W, H);
    if (!next.length) return null;
    const best = next[0].id, target = to.areas[best - 1];
    let joined = 0;
    for (const b of from.areas) {
      if (b.id === id || !near(b, target, 20)) continue;
      const [bu, bv] = wind(b.cells);
      const m = match(advect(b.cells, bu, bv, hours, W, H), to.lab, to.areas, W, H);
      if (m.length && m[0].id === best) joined++;
    }
    return { id: best, branches: next.length, joined };
  }

  // Following through wider areas (a lower rain level) holds a track together when the heavy core weakens for a step
  // or moves within the system. The wider area (its number in `wideLab`) that most of the cells lie in, or 0.
  function holder(cells, wideLab) {
    const count = new Map();
    for (const n of cells) if (wideLab[n] > 0) count.set(wideLab[n], (count.get(wideLab[n]) || 0) + 1);
    let best = 0, most = 0;
    for (const [id, c] of count) if (c > most) { best = id; most = c; }
    return best;
  }

  // The heavy areas of a step (`heavy.lab`, `heavy.areas`) held by wider area `id`, the one to show first: the best
  // match to `prev` (the last heavy area's cells, wind-shifted to this step) if given, else the largest.
  function inside(id, wideLab, heavy, prev) {
    const held = heavy.areas.filter((a) => holder(a.cells, wideLab) === id).sort((a, b) => b.cells.length - a.cells.length);
    if (!prev || held.length < 2) return held;
    const hit = match(prev, heavy.lab, heavy.areas, heavy.W, heavy.H).map((m) => m.id);
    const rank = (a) => { const k = hit.indexOf(a.id); return k < 0 ? hit.length : k; };
    return held.sort((a, b) => rank(a) - rank(b));
  }

  // A cheap filter before the overlap test: are two areas' middles within `deg` degrees?
  function near(a, b, deg) {
    const dLon = Math.abs(((a.midLon - b.midLon + 540) % 360) - 180);
    return Math.abs(a.midLat - b.midLat) <= deg && dLon <= deg;
  }

  // Great-circle distance (km) and compass bearing (degrees, 0 north, 90 east) from one [lon, lat] to another.
  function leg([lon1, lat1], [lon2, lat2]) {
    const r = Math.PI / 180, p1 = lat1 * r, p2 = lat2 * r, dl = (lon2 - lon1) * r;
    const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    const km = 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
    const b = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / r;
    return { km, bearing: (b + 360) % 360 };
  }

  const api = { MIN_OVERLAP, advect, match, step, leg, holder, inside };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RainTrack = api;
})(typeof self !== "undefined" ? self : this);
