// Contour tracing (marching squares), extrema and line smoothing on the data grid, for the labels.
// Moved out of web/map.js unchanged (27 December 2026); map.js imports it.

// Contour lines of a scalar grid (marching squares), joined into polylines, for
// the labels. The colour lines themselves are drawn on the GPU; this only finds
// where to put text, so it works at the grid's own resolution. `v` is w*h values
// row by row; a line is drawn at every multiple of `step`. Returns
// Map(level -> [ [[x, y], ...], ... ]) in fractional grid coordinates.
export function traceContours(v, w, h, step) {
  const perLevel = new Map();
  const get = (L) => {
    let s = perLevel.get(L);
    if (!s) { s = { pts: new Map(), list: [] }; perLevel.set(L, s); }
    return s;
  };
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = v[j * w + i], b = v[j * w + i + 1], c = v[(j + 1) * w + i + 1], d = v[(j + 1) * w + i];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      if (!(hi > lo)) continue;                       // flat, or NaN
      for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
        const mask = (a < L ? 1 : 0) | (b < L ? 2 : 0) | (c < L ? 4 : 0) | (d < L ? 8 : 0);
        if (mask === 0 || mask === 15) continue;
        const s = get(L);
        // An edge is named by its cell and direction, so the two cells that share
        // it name it the same way and their segments join up.
        const H = (x, y, v1, v2) => { const k = (y * w + x) * 2; if (!s.pts.has(k)) s.pts.set(k, [x + (L - v1) / (v2 - v1), y]); return k; };
        const V = (x, y, v1, v2) => { const k = (y * w + x) * 2 + 1; if (!s.pts.has(k)) s.pts.set(k, [x, y + (L - v1) / (v2 - v1)]); return k; };
        const T = () => H(i, j, a, b), R = () => V(i + 1, j, b, c), B = () => H(i, j + 1, d, c), Lf = () => V(i, j, a, d);
        const seg = (p, q) => s.list.push([p(), q()]);
        const centreBelow = (a + b + c + d) / 4 < L;
        switch (mask) {
          case 1: case 14: seg(Lf, T); break;
          case 2: case 13: seg(T, R); break;
          case 3: case 12: seg(Lf, R); break;
          case 4: case 11: seg(R, B); break;
          case 6: case 9:  seg(T, B); break;
          case 7: case 8:  seg(Lf, B); break;
          case 5:  if (centreBelow) { seg(T, R); seg(Lf, B); } else { seg(Lf, T); seg(R, B); } break;
          case 10: if (centreBelow) { seg(Lf, T); seg(R, B); } else { seg(T, R); seg(Lf, B); } break;
        }
      }
    }
  }
  const out = new Map();
  for (const [L, s] of perLevel) {
    const adj = new Map();
    s.list.forEach(([p, q], n) => {
      for (const k of [p, q]) { if (!adj.has(k)) adj.set(k, []); adj.get(k).push(n); }
    });
    const used = new Uint8Array(s.list.length);
    const walk = (from) => {                         // follow unused segments out of `from`
      const keys = [];
      for (let at = from; ;) {
        const n = (adj.get(at) || []).find((m) => !used[m]);
        if (n === undefined) break;
        used[n] = 1;
        at = s.list[n][0] === at ? s.list[n][1] : s.list[n][0];
        keys.push(at);
      }
      return keys;
    };
    const lines = [];
    for (let n = 0; n < s.list.length; n++) {
      if (used[n]) continue;
      used[n] = 1;
      const [p, q] = s.list[n];
      const tail = walk(q), head = walk(p);
      lines.push([...head.reverse(), p, q, ...tail].map((k) => s.pts.get(k)));
    }
    out.set(L, lines);
  }
  return out;
}

// Centres of high and low: points that are the maximum (minimum) of everything
// within `r` cells, and stand at least `depth` above (below) the mean of the ring
// at distance r, so a gentle bump on a flat field is not called a high. Cells
// within r of the edge are skipped, since what lies beyond is unknown. Returns
// [{ x, y, v, kind: "H" | "L", depth }].
export function findExtrema(v, w, h, r, depth) {
  if (w < 2 * r + 1 || h < 2 * r + 1) return [];
  const rowMax = new Float32Array(w * h), rowMin = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = r; x < w - r; x++) {
    let mx = -Infinity, mn = Infinity;
    for (let k = -r; k <= r; k++) { const q = v[y * w + x + k]; if (q > mx) mx = q; if (q < mn) mn = q; }
    rowMax[y * w + x] = mx; rowMin[y * w + x] = mn;
  }
  const out = [];
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    const c = v[y * w + x];
    if (!(c > -Infinity)) continue;
    let hi = true, lo = true;
    for (let k = -r; k <= r && (hi || lo); k++) {
      if (rowMax[(y + k) * w + x] > c) hi = false;
      if (rowMin[(y + k) * w + x] < c) lo = false;
    }
    if (!hi && !lo) continue;
    let sum = 0, cnt = 0;
    for (let k = -r; k <= r; k += 2) {
      sum += v[(y - r) * w + x + k] + v[(y + r) * w + x + k] + v[(y + k) * w + x - r] + v[(y + k) * w + x + r];
      cnt += 4;
    }
    const d = c - sum / cnt;
    if (hi && d >= depth) out.push({ x, y, v: c, kind: "H", depth: d });
    else if (lo && -d >= depth) out.push({ x, y, v: c, kind: "L", depth: -d });
  }
  // A plateau can give several equal maxima; keep the first of any pair closer than r.
  return out.filter((e, i) => !out.slice(0, i).some((o) => o.kind === e.kind && Math.hypot(o.x - e.x, o.y - e.y) < r));
}

// A traced line steps cell by cell, so its direction jitters at the scale of a
// label and MapLibre will not bend text along it. A few passes of neighbour
// averaging (ends held fixed, closed loops wrapped) and keeping every other
// point give a line the text can follow; it moves by a fraction of a cell.
export function smoothLine(pts, passes = 3) {
  const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
  let cur = closed ? pts.slice(0, -1) : pts.slice();
  const n = () => cur.length;
  for (let p = 0; p < passes && n() > 4; p++) {
    cur = cur.map((pt, i) => {
      if (!closed && (i < 2 || i > n() - 3)) return pt;
      let x = 0, y = 0;
      for (let k = -2; k <= 2; k++) { const q = cur[(i + k + n()) % n()]; x += q[0]; y += q[1]; }
      return [x / 5, y / 5];
    });
  }
  const kept = cur.filter((_, i) => i % 2 === 0 || i === n() - 1);
  return closed ? [...kept, kept[0]] : kept;
}
