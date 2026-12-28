// Pure tile geometry for a layer a run also publishes in tiles (pipeline/wind_tiles.py, REVISION 20): which
// tile rectangle a view needs, which tiles that is, the address of one, and the colour a mosaic starts from
// before any tile is drawn onto it. No DOM or map object here, so this is unit-testable on its own
// (tests/tiles.test.js); map.js's App methods gather the current view and manifest and call these.

// The tile rectangle (half-open ty/tx ranges, with a one-tile margin) a view needs, or null when tiling would
// mean more requests than the one picture it replaces: the globe (no flat lon/lat rectangle), more than one
// world copy on screen, or a view wide enough to need (almost) every tile anyway. The caller fetches every
// tile instead in that case, so neither regresses.
//   bounds: { west, east, south, north } in degrees, as MapLibre's LngLatBounds gives them (east may be less
//            than west is not handled here: a view that wraps the antimeridian by more than east-west>=360 is
//            caught below; a single crossing is fine since west/east stay plain degrees, not wrapped first).
//   shifts: App.worldShifts()'s result (which repeated copies of the world are visible).
//   meta:   the layer's manifest "tiles" block: { tile_deg, tile_cells, tiles: [nty, ntx] }.
export function desiredTileRect({ bounds, globeOn, shifts, meta }) {
  if (!bounds || globeOn) return null;
  if (shifts.length !== 1 || shifts[0] !== 0) return null;
  const south = Math.max(-90, bounds.south), north = Math.min(90, bounds.north);
  const west = bounds.west, east = bounds.east;
  if (east - west >= 360) return null;
  const deg = meta.tile_deg, [nty, ntx] = meta.tiles, margin = 1;
  const norm = (lon) => ((lon + 180) % 360 + 360) % 360;    // 0..360, 0 at 180 W
  const tx0 = Math.floor(norm(west) / deg) - margin, tx1 = Math.ceil(norm(east) / deg) + margin;
  if (tx1 - tx0 >= ntx) return null;
  return {
    ty0: Math.max(0, Math.floor((90 - north) / deg) - margin),
    ty1: Math.min(nty, Math.ceil((90 - south) / deg) + margin),
    tx0, tx1, nty, ntx,
  };
}

// Every (ty, tx) the rectangle covers, clamped in latitude and wrapped in longitude, each once.
export function tilesIn(rect) {
  const seen = new Map();
  for (let ty = rect.ty0; ty < rect.ty1; ty++) {
    const tyc = Math.max(0, Math.min(rect.nty - 1, ty));
    for (let tx = rect.tx0; tx < rect.tx1; tx++) {
      const txc = ((tx % rect.ntx) + rect.ntx) % rect.ntx;
      seen.set(`${tyc}-${txc}`, [tyc, txc]);
    }
  }
  return [...seen.values()];
}

// Every tile in the grid, in the same [ty, tx] shape as tilesIn(): the fallback when desiredTileRect() is null.
export function allTiles(meta) {
  const [nty, ntx] = meta.tiles;
  return Array.from({ length: nty * ntx }, (_, i) => [Math.floor(i / ntx), i % ntx]);
}

// The byte pattern a mosaic starts from, for the cells no tile has drawn over yet: "no signal", not whatever
// byte 0 happens to decode to. vector8 (wind) is signed about its range's midpoint, so zero wind is byte 128;
// a scalar layer's range starts at zero (windspeed: 0..70 m/s), so its zero is already byte 0.
export function fillColor(encoding) {
  return encoding === "vector8" ? "rgb(128,128,255)" : "rgb(0,0,0)";
}

// One tile's address under a run, versioned like the field pictures (map.js#fieldUrl): a forced rebuild of the
// same run changes the pipeline revision, not the path, so an old cached tile is never paired with a new one.
export function tileUrl(runPrefix, layer, step, ty, tx, revision) {
  return `${runPrefix}/tiles/${layer}/f${String(step).padStart(3, "0")}/${ty}-${tx}.webp?v=${revision ?? 0}`;
}
