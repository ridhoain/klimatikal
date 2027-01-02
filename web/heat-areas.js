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
    // The size limit can depend on where the area is: `maxKm2` is a number or a function of the mean latitude.
    const limit = (cells) => (typeof maxKm2 === "function" ? maxKm2(90 - (cells.reduce((s, n) => s + Math.floor(n / W), 0) / cells.length) * res) : maxKm2);
    // Splits an area that is too large around its cores (see the size rules).
    const split = (cells, lv) => {
      if (sizeOf(cells) <= limit(cells)) return [cells];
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
      const parts = split(cells, level), cut = parts.length > 1 ? n0 : null;    // pieces of one split share `cut`
      for (const part of parts) {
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
        areas.push({ id, cut, cells: part, peak, peakN, km2, extKm2, lon: (peakN % W) * res - 180, lat: 90 - Math.floor(peakN / W) * res,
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

  // Marching squares on a field sampled on an fw x fh grid of points (row-major, y down): the closed lines where it
  // crosses 0, with the crossing placed by linear interpolation along each cell edge, in point units. Points on the
  // grid's border must be below 0 so every line closes. Each cell edge that is crossed is visited once from each side
  // in opposite directions, so the segments chain into rings: a segment runs from an edge left going clockwise round
  // its cell (inside to outside) to the next edge entered clockwise (outside to inside), or the previous one at a
  // saddle whose centre is outside, so two inside corners that only meet diagonally stay apart unless the middle of
  // the cell is inside too. Outer rings and holes come out with opposite signs of signedArea.
  function contour(field, fw, fh) {
    const ptOf = new Map(), next = new Map();
    const edgePt = (id, x0, y0, x1, y1) => {
      if (!ptOf.has(id)) {
        const p = field[y0 * fw + x0], q = field[y1 * fw + x1], t = p / (p - q);
        ptOf.set(id, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      }
      return id;
    };
    for (let j = 0; j < fh - 1; j++) for (let i = 0; i < fw - 1; i++) {
      const a = field[j * fw + i], b = field[j * fw + i + 1], c = field[(j + 1) * fw + i + 1], d = field[(j + 1) * fw + i];
      const ins = [a >= 0, b >= 0, c >= 0, d >= 0];
      if (ins[0] === ins[1] && ins[1] === ins[2] && ins[2] === ins[3]) continue;
      // edges clockwise from the top: (corner before, corner after, edge id, endpoints)
      const E = [
        [0, 1, 2 * (j * fw + i), i, j, i + 1, j],
        [1, 2, 2 * (j * fw + i + 1) + 1, i + 1, j, i + 1, j + 1],
        [2, 3, 2 * ((j + 1) * fw + i), i + 1, j + 1, i, j + 1],
        [3, 0, 2 * (j * fw + i) + 1, i, j + 1, i, j],
      ];
      const cross = [];
      for (const [p, q, id, x0, y0, x1, y1] of E) {
        if (ins[p] === ins[q]) continue;
        // an edge id names the edge whichever way it is walked; the point is computed from its stored corner order
        const lo = (p === 2 || p === 3) ? [x1, y1, x0, y0] : [x0, y0, x1, y1];
        cross.push({ out: ins[p], id: edgePt(id, ...lo) });
      }
      const centreIn = (a + b + c + d) / 4 >= 0, n = cross.length;
      for (let k = 0; k < n; k++) {
        if (!cross[k].out) continue;
        let m = k;
        do { m = n === 4 && !centreIn ? (m + n - 1) % n : (m + 1) % n; } while (cross[m].out);
        next.set(cross[k].id, cross[m].id);
      }
    }
    const out = [];
    for (const start of next.keys()) {
      if (!next.has(start)) continue;
      const ring = [];
      let k = start;
      while (next.has(k)) { ring.push(ptOf.get(k)); const nk = next.get(k); next.delete(k); k = nk; }
      if (ring.length >= 3) out.push(ring);
    }
    return out;
  }

  // One area's outline traced on a finer grid, `f` points per model cell, from `sample(lon, lat)`, the value the map
  // shows there (the height-adjusted value where the terrain is loaded), measured from the area's level. Which points
  // belong to the area is blended too, so the outline does not step round the model cells: each cell scores 1 when it
  // is in the area, 0 when it is in another one, and, when it is in none, 1 if its nearest neighbour in an area is this
  // one (else 0); the scores are smoothed over the eight neighbours and read between cell centres, and a point counts
  // where that reaches one half. So a hot valley up to about a cell beyond the area is included, a cooled ridge inside
  // is left out, and where two parts of a split area meet the line runs smoothly between them. Returns polygons
  // (outer ring first, then its holes) in lon/lat, smoothed once, specks under a tenth of a cell left out; empty when
  // nothing reaches the level.
  function fineRings(lab, W, H, a, sample, f = 8) {
    const res = 360 / W;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const n of a.cells) { const x = n % W, y = (n - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= 2; y0 -= 2; x1 += 2; y1 += 2;             // the neighbouring cells reach 1.5 cells out; the border stays empty
    const labAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : lab[y * W + x];
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, score = new Float32Array(cw * ch), soft = new Float32Array(cw * ch);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const x = x0 + i, y = y0 + j, l = labAt(x, y);
      if (l > 0) { score[j * cw + i] = l === a.id ? 1 : 0; continue; }
      let best = 0, bd = Infinity;                  // in no area: goes with its nearest neighbour that is in one
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const m = labAt(x + dx, y + dy), d = dx * dx + dy * dy;
        if (m > 0 && d < bd) { bd = d; best = m; }
      }
      score[j * cw + i] = best === a.id ? 1 : 0;
    }
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {   // 1-2-1 smoothing, the box edge held at 0
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const ii = i + dx, jj = j + dy;
        if (ii >= 0 && jj >= 0 && ii < cw && jj < ch) sum += score[jj * cw + ii] * (2 - Math.abs(dx)) * (2 - Math.abs(dy));
      }
      soft[j * cw + i] = sum / 16;
    }
    const softAt = (cx, cy) => {                    // bilinear between cell centres, in box cell units
      const i = Math.max(0, Math.min(cw - 1.001, cx)), j = Math.max(0, Math.min(ch - 1.001, cy));
      const i0 = Math.floor(i), j0 = Math.floor(j), ti = i - i0, tj = j - j0;
      return (1 - tj) * ((1 - ti) * soft[j0 * cw + i0] + ti * soft[j0 * cw + i0 + 1]) + tj * ((1 - ti) * soft[(j0 + 1) * cw + i0] + ti * soft[(j0 + 1) * cw + i0 + 1]);
    };
    const fw = (x1 - x0) * f + 1, fh = (y1 - y0) * f + 1, field = new Float32Array(fw * fh);
    for (let v = 0; v < fh; v++) for (let u = 0; u < fw; u++) {
      if (u === 0 || v === 0 || u === fw - 1 || v === fh - 1) { field[v * fw + u] = -1; continue; }
      const member = (softAt(u / f, v / f) - 0.5) * 8;            // about ±4 at the middle of a cell: in °C-like units
      if (member <= -3.99) { field[v * fw + u] = member; continue; }   // no part of this area near: no need to sample
      const val = sample((x0 + u / f) * res - 180, 90 - (y0 + v / f) * res);
      const s = Number.isFinite(val) ? val : -1;
      const fv = Math.min(s, member);
      field[v * fw + u] = fv === 0 ? 1e-4 : fv;          // the level itself counts as in
    }
    const minA = 0.1 * f * f, outer = [], holes = [];
    for (const r of contour(field, fw, fh)) {
      const sm = chaikin(r, 1), A = signedArea(sm);
      if (Math.abs(A) < minA) continue;
      (A > 0 ? outer : holes).push(sm);
    }
    const polys = outer.map((r) => [r]);
    for (const h of holes) { const p = polys.find((pp) => inRing(h[0], pp[0])); if (p) p.push(h); }
    const P = ([u, v]) => [(x0 + u / f) * res - 180, 90 - (y0 + v / f) * res];
    return polys.map((poly) => poly.map((r) => { const c = r.map(P).reverse(); c.push(c[0]); return c; }));
  }

  // One area's outline as the smooth line where the field itself crosses `level`, read between cell centres (bilinear,
  // `f` points per cell) instead of along the cell edges. The area's own cells count at least half a level above it, so
  // an area that only just reaches the level, or an empty cell bridging two pieces, keeps some width; cells of other
  // areas are mirrored below the level, so two neighbours meet about halfway. Same output as one `toGeoJSON` geometry.
  function isoRings(lab, W, H, a, values, level, f = 4) {
    const res = 360 / W, own = new Set(a.cells);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const n of a.cells) { const x = n % W, y = (n - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= 1; y0 -= 1; x1 += 1; y1 += 1;
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, cell = new Float32Array(cw * ch);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const x = x0 + i, y = y0 + j;
      if (x < 0 || y < 0 || x >= W || y >= H) { cell[j * cw + i] = -level; continue; }
      const n = y * W + x, d = values[n] - level;
      cell[j * cw + i] = own.has(n) ? Math.max(d, level / 2) : lab[n] > 0 ? -Math.max(Math.abs(d), level / 2) : Math.min(d, -1e-3);
    }
    const fw = (cw - 1) * f + 1, fh = (ch - 1) * f + 1, field = new Float32Array(fw * fh);
    for (let v = 0; v < fh; v++) for (let u = 0; u < fw; u++) {
      if (u === 0 || v === 0 || u === fw - 1 || v === fh - 1) { field[v * fw + u] = -level; continue; }
      const i = Math.min(cw - 2, Math.floor(u / f)), j = Math.min(ch - 2, Math.floor(v / f)), s = u / f - i, t = v / f - j, k = j * cw + i;
      const z = (1 - t) * ((1 - s) * cell[k] + s * cell[k + 1]) + t * ((1 - s) * cell[k + cw] + s * cell[k + cw + 1]);
      field[v * fw + u] = z === 0 ? 1e-4 : z;
    }
    const outer = [], holes = [];
    for (const r of contour(field, fw, fh)) { const sm = chaikin(r, 1); (signedArea(sm) > 0 ? outer : holes).push(sm); }
    const polys = outer.map((r) => [r]);
    for (const h of holes) { const p = polys.find((pp) => inRing(h[0], pp[0])); if (p) p.push(h); }
    const P = ([u, v]) => [(x0 + u / f) * res - 180, 90 - (y0 + v / f) * res];
    return polys.map((poly) => poly.map((r) => { const c = r.map(P).reverse(); c.push(c[0]); return c; }));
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

  // Is a point inside a drawn area? `coords` is a GeoJSON MultiPolygon's coordinates in lon/lat; inside an outer ring
  // and not inside one of its holes (even-odd over each polygon's rings).
  function inShape(coords, lng, lat) {
    for (const poly of coords) {
      let c = false;
      for (const r of poly) if (inRing([lng, lat], r)) c = !c;
      if (c) return true;
    }
    return false;
  }

  // Places whose name could be read as a different, bigger place: a village or town that shares its name with a city
  // (OpenStreetMap city or 100,000 people or more) more than half a degree away, such as the village of Bandung near
  // Brebes. `all` is the whole place list ({ n, lng, lat, cls, pop }); returns a test for one place.
  function misleading(all) {
    const cities = new Map();
    for (const p of all) if ((p.cls || 0) >= 3 || (p.pop || 0) >= 100000) {
      if (!cities.has(p.n)) cities.set(p.n, []);
      cities.get(p.n).push(p);
    }
    return (t) => {
      if ((t.cls || 0) >= 3 || (t.pop || 0) >= 100000) return false;
      const c = cities.get(t.name ?? t.n);
      return !!c && c.some((p) => Math.hypot(p.lng - t.lng, p.lat - t.lat) > 0.5);
    };
  }

  // The places an area is named after: up to three of the places inside its drawn outline, villages included. The most
  // important comes first; each next one is at least `spread` degrees (0.25, about 28 km, unless the caller scales it to
  // the area) from those already chosen, so the name spans the area instead of listing neighbouring villages. `towns` are { name, lng, lat } in order of importance.
  function namePlaces(towns, max = 3, spread = 0.25) {
    const out = [];
    for (const t of towns) {
      if (out.length >= max) break;
      if (out.some((o) => o.name === t.name || Math.hypot(o.lng - t.lng, o.lat - t.lat) < spread)) continue;
      out.push(t);
    }
    return out.map((t) => t.name);
  }

  // From 10,000 km² (about 13 model cells in the tropics, a third of Central Java) an area's province or state is
  // shown under its title ("Northern part of East Java"), or is the title when no place inside is named.
  const REGION_KM2 = 10000;

  // How a large area sits in the provinces or states (regions) it covers. `hits` has one entry per model cell of the
  // area: { r, lng, lat }, r the region the cell centre is in ({ n, i, a: km², m: [lon, lat] centre, b: bbox }) or
  // null over sea. Returns null when no cell is on land; else
  //   { kind: "two", r, r2 }  when a second region holds 30 % or more of the land cells,
  //   { kind: "much", r }     when the area covers half or more of its main region,
  //   { kind: "part", r, dir } otherwise, dir one of north, north-east, east, ... or centre: where the area's land
  //                           cells sit against the region's centre, in units of the region's half width and height
  //                           (a third or more off the centre counts).
  function describeRegion(hits, km2) {
    const count = new Map();
    let land = 0;
    for (const h of hits) if (h.r) { land++; count.set(h.r, (count.get(h.r) || 0) + 1); }
    if (!land) return null;
    const ranked = [...count.entries()].sort((p, q) => q[1] - p[1]);
    const [r, n1] = ranked[0];
    if (ranked.length > 1 && ranked[1][1] >= 0.3 * land) return { kind: "two", r, r2: ranked[1][0] };
    if (r.a > 0 && (km2 * n1) / hits.length >= 0.5 * r.a) return { kind: "much", r };
    let sx = 0, sy = 0;
    for (const h of hits) if (h.r === r) { sx += h.lng; sy += h.lat; }
    sx /= n1; sy /= n1;
    const hw = Math.max(0.25, (r.b[2] - r.b[0]) / 2), hh = Math.max(0.25, (r.b[3] - r.b[1]) / 2);
    const dx = (sx - r.m[0]) / hw, dy = (sy - r.m[1]) / hh;
    const ns = dy >= 1 / 3 ? "north" : dy <= -1 / 3 ? "south" : "", ew = dx >= 1 / 3 ? "east" : dx <= -1 / 3 ? "west" : "";
    return { kind: "part", r, dir: ns && ew ? `${ns}-${ew}` : ns || ew || "centre" };
  }

  // The panel title for a region description, in English ("Northern Western Australia", "Northern part of Central
  // Java" when the name already starts with a direction, "Much of ...", "... and ...") or Indonesian ("Bagian utara
  // Australia Barat", "Sebagian besar ...", "... dan ...").
  const DIR = {
    north: ["Northern", "utara"], south: ["Southern", "selatan"], east: ["Eastern", "timur"], west: ["Western", "barat"],
    "north-east": ["North-eastern", "timur laut"], "north-west": ["North-western", "barat laut"],
    "south-east": ["South-eastern", "tenggara"], "south-west": ["South-western", "barat daya"], centre: ["Central", "tengah"],
  };
  function regionTitle(d, lang = "en") {
    const id = lang === "id", nm = (r) => (id ? r.i || r.n : r.n);
    if (d.kind === "two") return `${nm(d.r)} ${id ? "dan" : "and"} ${nm(d.r2)}`;
    if (d.kind === "much") return `${id ? "Sebagian besar" : "Much of"} ${nm(d.r)}`;
    const [en, ind] = DIR[d.dir];
    if (id) return `Bagian ${ind} ${nm(d.r)}`;
    return /^(north|south|east|west|central|northern|southern|eastern|western|upper|lower|greater)\b/i.test(d.r.n)
      ? `${en} part of ${d.r.n}` : `${en} ${d.r.n}`;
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

  const api = { MIN_KM2, MIN_CELLS, MAX_KM2, SPLIT_STEP, find, chaikin, signedArea, rings, contour, fineRings, isoRings, namePlaces, inShape, misleading, REGION_KM2, describeRegion, regionTitle, toGeoJSON, areaNear, follow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HeatAreas = api;
})(typeof self !== "undefined" ? self : this);
