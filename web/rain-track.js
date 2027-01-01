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

  // 3-hour steps are linked without any wind shift, on an overlap of at least MIN_OVERLAP of the LARGER area. In a
  // test on 10 forecast runs held back for it this made chance links rarer than the earlier rule (850 hPa wind, share
  // of the smaller area) while losing few real ones (klimatikal-docs, docs/rain-link-test). Longer steps were not
  // tested and keep the earlier rule.
  const STRICT_HOURS = 3;
  const strict = (hours) => Math.abs(hours) <= STRICT_HOURS;

  // The areas of another step (its `lab` and `areas` from HeatAreas.find) that the shifted cells land on or right
  // beside (one cell of slack), best overlap first: [{ id, overlap }]. The overlap needed is a share of the smaller of
  // the two areas, or with `larger` of the larger one.
  function match(cells, lab, areas, W, H, larger = false) {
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
      .filter(([l, c]) => c >= MIN_OVERLAP * (larger ? Math.max : Math.min)(cells.length, areas[l - 1].cells.length))
      .map(([id, overlap]) => ({ id, overlap }))
      .sort((p, q) => q.overlap - p.overlap || areas[q.id - 1].cells.length - areas[p.id - 1].cells.length);
  }

  // One step of a track. `from` is the area's step (a find() result) and `id` the area in it; `to` is the next step in
  // the direction walked and `hours` the signed time to it. `wind(cells)` gives the mean [u, v] over cells. Returns
  // null when nothing follows, else { id, branches, joined }: the main match, how many areas of `to` matched (more
  // than one: it splits going forward, or was several going back), and how many other areas of `from` have the same
  // main match (they merge into it going forward, or split from it going back).
  function step(from, id, to, hours, wind, W, H) {
    const a = from.areas[id - 1], [u, v] = wind(a.cells), larger = strict(hours);
    const next = match(advect(a.cells, u, v, hours, W, H), to.lab, to.areas, W, H, larger);
    if (!next.length) return null;
    const best = next[0].id, target = to.areas[best - 1];
    let joined = 0;
    for (const b of from.areas) {
      if (b.id === id || !near(b, target, 20)) continue;
      const [bu, bv] = wind(b.cells);
      const m = match(advect(b.cells, bu, bv, hours, W, H), to.lab, to.areas, W, H, larger);
      if (m.length && m[0].id === best) joined++;
    }
    return { id: best, branches: next.length, joined };
  }

  // Groups 0..n-1 that `linked(i, j)` connects, directly or through others.
  function groups(n, linked) {
    const root = Array.from({ length: n }, (_, i) => i), top = (i) => (root[i] === i ? i : (root[i] = top(root[i])));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (top(i) !== top(j) && linked(i, j)) root[top(j)] = top(i);
    const out = new Map();
    for (let i = 0; i < n; i++) { const t = top(i); if (!out.has(t)) out.set(t, []); out.get(t).push(i); }
    return [...out.values()];
  }

  // Several areas as one: all their cells, the summed size, the highest peak, the mean position of the cells.
  function unite(parts, id) {
    if (parts.length === 1) return { ...parts[0], id };
    const cells = parts.flatMap((a) => a.cells), top = parts.reduce((p, q) => (q.peak > p.peak ? q : p));
    const mean = (k) => parts.reduce((s, a) => s + a[k] * a.cells.length, 0) / cells.length;
    const sum = (k) => parts.reduce((s, a) => s + a[k], 0);
    return { ...top, id, cells, km2: sum("km2"), extKm2: sum("extKm2"), midLon: mean("midLon"), midLat: mean("midLat") };
  }

  const relabel = (areas, size) => {
    const lab = new Int32Array(size);
    for (const a of areas) for (const n of a.cells) lab[n] = a.id;
    return lab;
  };

  // Heavy areas with at most one empty cell between them (about 28 km) become one system, and the wider areas holding
  // the pieces of a system are followed as one. `heavy` and `wide` are HeatAreas.find results. Sizes and rates come
  // from the heavy cells only; `draw` adds the empty cells between the pieces, so a system gets one outline.
  function systems(heavy, wide, W, H) {
    const parts = heavy.areas, bridge = parts.map(() => []);
    // The empty cells halfway between two areas that are two cells apart; none when they are farther apart.
    const between = (i, j) => {
      const out = [];
      let near = false;
      for (const n of parts[i].cells) for (const m of parts[j].cells) {
        const x = n % W, y = (n - x) / W, X = m % W, Y = (m - X) / W;
        if (Math.abs(x - X) > 2 || Math.abs(y - Y) > 2) continue;
        near = true;
        for (const cy of [Math.floor((y + Y) / 2), Math.ceil((y + Y) / 2)]) {
          for (const cx of [Math.floor((x + X) / 2), Math.ceil((x + X) / 2)]) if (!(heavy.lab[cy * W + cx] > 0)) out.push(cy * W + cx);
        }
      }
      if (near) bridge[i].push(...out);
      return near;
    };
    const found = parts.map(() => []);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (between(i, j)) { found[i].push(j); found[j].push(i); }
    const grouped = groups(parts.length, (i, j) => found[i].includes(j));
    const areas = grouped.map((g, k) => unite(g.map((i) => parts[i]), k + 1));
    const draw = areas.map((a, k) => ({ ...a, cells: [...new Set([...a.cells, ...grouped[k].flatMap((i) => bridge[i])])] }));
    const holders = areas.map((a) => new Set(a.cells.map((n) => wide.lab[n]).filter((l) => l > 0)));
    const wider = groups(wide.areas.length, (i, j) => holders.some((h) => h.has(i + 1) && h.has(j + 1)))
      .map((g, k) => unite(g.map((i) => wide.areas[i]), k + 1));
    return {
      lab: relabel(areas, W * H), areas,
      draw: { lab: relabel(draw, W * H), areas: draw },
      wide: { lab: relabel(wider, W * H), areas: wider },
    };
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

  const api = { MIN_OVERLAP, strict, advect, match, step, systems, leg, holder, inside };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RainTrack = api;
})(typeof self !== "undefined" ? self : this);
