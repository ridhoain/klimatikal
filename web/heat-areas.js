// Heat stress areas for the weather map's Heat stress preset: the cells at or above a level (Very strong UTCI, 38 °C)
// grouped into areas of touching cells, outlined as smoothed polygons, and followed from one time to the next by
// overlap. Pure functions on a global lat/lon grid (row 0 at 90° N, cell centres at whole multiples of the cell size),
// used by map.js and tested in tests/heat-areas.test.js. No dependencies.
(function (root) {
  "use strict";

  // Size rules. An area needs at least MIN_KM2 and at least MIN_CELLS cells, so any two touching 0.25° cells count from the
  // tropics to about 50° latitude (two cells are about 1,500 km² near the equator); a smaller hot group is marked -1 and keeps only its warning triangle on the map. An area larger than
  // MAX_KM2 (about the size of Java) is split around its separate hot cores: the level is raised SPLIT_STEP °C at a time
  // until at least two cores of MIN_KM2 or more stand apart, every cell of the area then joins one core along the heat
  // (a watershed, see split), and each part that is still too large is split again from that level. An area with a single core at every level stays whole.
  const MIN_KM2 = 1000, MIN_CELLS = 2, MAX_KM2 = 150000, SPLIT_STEP = 2, SPLIT_MAX_RAISE = 12;

  // Groups the cells where A + (B - A) * blend >= level (eight neighbours, no wrap across the date line) into areas,
  // under the size rules above (each can be changed in `o`). Returns { lab, areas }: lab holds each cell's area number
  // (1, 2, ...; 0 for none, -1 for a group too small to count), and each area its cells, peak (value and cell, at its
  // centre), the mean position of its cells (midLon, midLat), size in km² and the part at or above `extreme`.
  function find(A, B, blend, o) {
    const { W, H, level, extreme = Infinity, minKm2 = MIN_KM2, minCells = MIN_CELLS, maxKm2 = MAX_KM2,
      splitStep = SPLIT_STEP, splitMaxRaise = SPLIT_MAX_RAISE } = o;
    const res = 360 / W;
    const val = (n) => A[n] + (B[n] - A[n]) * blend;
    const cellKm2 = (n) => (111.32 * res) ** 2 * Math.max(0, Math.cos((90 - Math.floor(n / W) * res) * Math.PI / 180));
    const sizeOf = (cells) => cells.reduce((s, n) => s + cellKm2(n), 0);
    const big = (cells) => cells.length >= minCells && sizeOf(cells) >= minKm2;
    // Each cell's eight neighbours inside the grid.
    const around = (n, f) => {
      const x = n % W, y = (n - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < W && yy < H) f(yy * W + xx);
      }
    };
    // Groups of touching cells among `cells` (a Set) where the value reaches `lv`.
    const groups = (cells, lv) => {
      const seen = new Set(), out = [];
      for (const n0 of cells) {
        if (seen.has(n0) || !(val(n0) >= lv)) continue;
        const g = [n0], stack = [n0];
        seen.add(n0);
        while (stack.length) around(stack.pop(), (m) => { if (!seen.has(m) && cells.has(m) && val(m) >= lv) { seen.add(m); g.push(m); stack.push(m); } });
        out.push(g);
      }
      return out;
    };
    // Splits an area that is too large around its cores (see the size rules).
    const split = (cells, lv) => {
      if (sizeOf(cells) <= maxKm2) return [cells];
      const set = new Set(cells);
      for (let L = lv + splitStep; L <= level + splitMaxRaise; L += splitStep) {
        const cores = groups(set, L).filter(big);
        if (cores.length < 2) continue;
        // A watershed (priority flood): from the cores outward, the hottest cell on the edge of what is taken goes next and
        // joins the core it was reached from; equal values go first in, first out, so a flat stretch is shared out by
        // distance. A part follows the heat down from its core, and the border falls along the cooler valley between two
        // cores, not along a straight line.
        const owner = new Map(), parts = cores.map(() => []);
        const heap = [];                             // [value, order, cell, core], hottest and then earliest on top
        let order = 0;
        const above = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] < b[1]);
        const push = (e) => {
          heap.push(e);
          for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (!above(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; }
        };
        const pop = () => {
          const top = heap[0], last = heap.pop();
          if (heap.length) {
            heap[0] = last;
            for (let i = 0; ;) {
              const l = 2 * i + 1, r = l + 1;
              let m = i;
              if (l < heap.length && above(heap[l], heap[m])) m = l;
              if (r < heap.length && above(heap[r], heap[m])) m = r;
              if (m === i) break;
              [heap[i], heap[m]] = [heap[m], heap[i]]; i = m;
            }
          }
          return top;
        };
        const reach = (n, k) => around(n, (m) => { if (set.has(m) && !owner.has(m)) push([val(m), order++, m, k]); });
        cores.forEach((c, k) => c.forEach((n) => owner.set(n, k)));
        cores.forEach((c, k) => c.forEach((n) => reach(n, k)));
        while (heap.length) {
          const [, , n, k] = pop();
          if (owner.has(n)) continue;
          owner.set(n, k);
          reach(n, k);
        }
        for (const n of cells) parts[owner.has(n) ? owner.get(n) : 0].push(n);
        return parts.flatMap((p) => split(p, L));
      }
      return [cells];
    };

    const lab = new Int32Array(W * H), areas = [], stack = [];
    for (let n0 = 0; n0 < W * H; n0++) {
      if (lab[n0] || !(val(n0) >= level)) continue;
      const cells = [n0];
      lab[n0] = -1; stack.push(n0);
      while (stack.length) around(stack.pop(), (m) => { if (!lab[m] && val(m) >= level) { lab[m] = -1; cells.push(m); stack.push(m); } });
      if (!big(cells)) continue;                     // stays -1
      for (const part of split(cells, level)) {
        const id = areas.length + 1;
        let peak = -Infinity, peakN = part[0], km2 = 0, extKm2 = 0;
        for (const n of part) {
          const v = val(n), a = cellKm2(n);
          lab[n] = id; km2 += a;
          if (v >= extreme) extKm2 += a;
          if (v > peak) { peak = v; peakN = n; }
        }
        let sx = 0, sy = 0;
        for (const n of part) { sx += n % W; sy += Math.floor(n / W); }
        areas.push({ id, cells: part, peak, peakN, km2, extKm2, lon: (peakN % W) * res - 180, lat: 90 - Math.floor(peakN / W) * res,
          midLon: (sx / part.length) * res - 180, midLat: 90 - (sy / part.length) * res });
      }
    }
    return { lab, areas };
  }

  // Two passes of Chaikin's corner cutting on a closed ring, so the outline is not a staircase of grid squares.
  function chaikin(r, passes = 2) {
    for (let t = 0; t < passes; t++) {
      const o = [];
      for (let j = 0; j < r.length; j++) {
        const p = r[j], q = r[(j + 1) % r.length];
        o.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]], [0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
      }
      r = o;
    }
    return r;
  }

  // Shoelace area of a closed ring in grid units (y down): positive when the ring runs clockwise on screen.
  function signedArea(r) {
    let s = 0;
    for (let j = 0; j < r.length; j++) { const p = r[j], q = r[(j + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; }
    return s / 2;
  }

  function inRing(pt, r) {                          // even-odd rule
    let c = false;
    for (let j = 0, k = r.length - 1; j < r.length; k = j++) {
      if ((r[j][1] > pt[1]) !== (r[k][1] > pt[1]) && pt[0] < (r[k][0] - r[j][0]) * (pt[1] - r[j][1]) / (r[k][1] - r[j][1]) + r[j][0]) c = !c;
    }
    return c;
  }

  // One area's outline as polygon rings in grid-vertex units (vertex (x, y) is the top-left corner of cell (x, y)).
  // The cell edges that face outside the area are walked clockwise on screen, so they chain into closed rings: outer
  // rings come out clockwise and holes anticlockwise. Each hole goes with the outer ring that contains it.
  function rings(lab, W, H, a, passes = 2) {
    const V = W + 1;
    const inA = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === a.id;
    const next = new Map();
    const add = (x0, y0, x1, y1) => { const k = y0 * V + x0; if (!next.has(k)) next.set(k, []); next.get(k).push(y1 * V + x1); };
    for (const n of a.cells) {
      const x = n % W, y = (n - x) / W;
      if (!inA(x, y - 1)) add(x, y, x + 1, y);
      if (!inA(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!inA(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!inA(x - 1, y)) add(x, y + 1, x, y);
    }
    const outer = [], holes = [];
    for (const [k0, outs] of next) {
      while (outs.length) {
        const ring = [k0];
        let k = outs.pop();
        while (k !== k0) { ring.push(k); const o = next.get(k); if (!o || !o.length) break; k = o.pop(); }
        const r = chaikin(ring.map((q) => [q % V, Math.floor(q / V)]), passes);
        (signedArea(r) > 0 ? outer : holes).push(r);
      }
    }
    const polys = outer.map((r) => [r]);
    for (const h of holes) { const p = polys.find((pp) => inRing(h[0], pp[0])); if (p) p.push(h); }
    return polys;
  }

  // All areas as a GeoJSON FeatureCollection of MultiPolygons in lon/lat, one feature per area with the area number as
  // its id; x is 1 when the area's peak reaches `extreme`. With north up, the rings are reversed so that outer rings run
  // anticlockwise and holes clockwise, as RFC 7946 asks.
  function toGeoJSON(lab, areas, W, H, extreme = Infinity) {
    const res = 360 / W, P = ([vx, vy]) => [-180 + (vx - 0.5) * res, 90 - (vy - 0.5) * res];
    const features = areas.map((a) => ({
      type: "Feature", id: a.id,
      geometry: { type: "MultiPolygon", coordinates: rings(lab, W, H, a).map((poly) => poly.map((r) => { const c = r.map(P).reverse(); c.push(c[0]); return c; })) },
      properties: { id: a.id, x: a.peak >= extreme ? 1 : 0, peak: Math.round(a.peak) },
    }));
    return { type: "FeatureCollection", features };
  }

  // The area at a point, or the nearest one within `reach` cells (a warning triangle can sit just outside the raw cells
  // when the height adjustment moved it). 0 when there is none.
  function areaNear(lab, W, H, lon, lat, reach = 2) {
    const res = 360 / W, cx = Math.round((lon + 180) / res), cy = Math.round((90 - lat) / res);
    let best = 0, bd = Infinity;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const l = lab[y * W + x], d = dx * dx + dy * dy;
      if (l > 0 && d < bd) { bd = d; best = l; }
    }
    return best;
  }

  // Following an area through time: the area at the new time that shares the most cells with the old one, or 0.
  function follow(lab, cells) {
    const count = new Map();
    for (const n of cells) { const l = lab[n]; if (l > 0) count.set(l, (count.get(l) || 0) + 1); }
    let best = 0, bn = 0;
    for (const [l, c] of count) if (c > bn) { bn = c; best = l; }
    return best;
  }

  const api = { MIN_KM2, MIN_CELLS, MAX_KM2, SPLIT_STEP, find, chaikin, signedArea, rings, toGeoJSON, areaNear, follow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HeatAreas = api;
})(typeof self !== "undefined" ? self : this);
