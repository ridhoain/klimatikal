// The two WebGL layers MapLibre draws for the map: the colour field (and its contour lines) and the wind
// particles, as one custom layer (WeatherLayer), with their shaders and the particle tuning constants.
// Moved out of web/map.js unchanged (27 December 2026); map.js imports it.
import { GLSL_DECODE, program, rampTexture, texture } from "./gl.js?v=50bcbe271a";
import { PTYPE_CLASSES, RAMPS, dataOf } from "./ramps.js?v=6f7a15810e";

// Wind particle speed, in pixels per frame for a 10 m/s wind. Lower is slower.
// Override while tuning with ?windspeed=0.5 (a multiplier on this value).
export const WIND_PX_PER_FRAME = 0.25;

export const WIND_SPEED = Number(new URLSearchParams(location.search).get("windspeed")) || 1;

// A particle is drawn as a streak this many steps long, so slow motion still
// has a visible trail. It is a drawing choice and does not change the motion.
// 24 steps at 0.25 px per step is a 6px streak for a 10 m/s wind (about 18px
// for a 30 m/s one), twice the length it had when it moved twice as fast.
export const WIND_TRAIL_STEPS = 24;

// Shortest streak, in pixels, that a slow particle is stretched to. Override while tuning with ?mintrail=4 (0 turns it off).
export const WIND_MIN_TRAIL_PX = (() => { const v = new URLSearchParams(location.search).get("mintrail"); return v === null || v === "" ? 3 : Number(v); })();

// Particles per screen pixel to aim for when zoomed in, where the particles are kept in view.
// Override while tuning with ?density=0.02.
export const WIND_VIEW_DENSITY = (() => { const v = new URLSearchParams(location.search).get("density"); return v === null || v === "" ? 0.012 : Number(v); })();

// How many particles: side x side. Override while tuning with ?particles=384.
export const WIND_SIDE = Math.min(640, Math.max(64, Number(new URLSearchParams(location.search).get("particles")) || (matchMedia("(pointer: coarse)").matches ? 256 : 320)));

// How strongly slow air sheds particles. Particles are respawned faster the slower the wind (see UPDATE_FS) so
// that lingering does not pile them up there; at 1 that cancels the lingering exactly, below 1 the slow areas
// keep more of them. Only winds under 8 m/s are affected, so the strong-wind areas look as before.
// Override while tuning with ?lowwind=0.6.
export const WIND_SLOW_DROP_EXP = (() => { const v = new URLSearchParams(location.search).get("lowwind"); return v === null || v === "" ? 0.1 : Number(v); })();

export const ENCODING_ID = { scalar8: 0, scalar16: 1, vector8: 2 };

// ---------------------------------------------------------------------------
// Layer 1: the colour field. One quad over the whole world; every fragment
// converts its mercator position to a latitude and samples the data there.
// ---------------------------------------------------------------------------
// Vertex projection shared by the colour field and the particles. On the flat
// map this is just u_matrix. On the globe it is MapLibre 5's own globe maths
// (see the vertexShaderPrelude it hands a custom layer): mercator 0..1 ->
// point on the unit sphere -> u_gmatrix, with the clipping-plane trick that
// sends the far side of the planet outside the depth range, and the blend
// with the flat map while MapLibre animates between the two projections.
// Kept in ESSL 1.00 so the fragment shaders need no change.
export const GLSL_PROJECT = `
  uniform float u_globe, u_gtrans;
  uniform mat4 u_gmatrix, u_gfallback;
  uniform vec4 u_gclip;
  vec4 projectWorld(vec2 m) {
    if (u_globe < 0.5) return u_matrix * vec4(m, 0.0, 1.0);
    const float GPI = 3.1415926535897932;
    float lon = m.x * GPI * 2.0 + GPI;
    float lat = 2.0 * atan(exp(GPI - m.y * GPI * 2.0)) - GPI * 0.5;
    float c = cos(lat);
    vec3 p = vec3(sin(lon) * c, sin(lat), cos(lon) * c);
    vec4 g = u_gmatrix * vec4(p, 1.0);
    g.z = (1.0 - (dot(p, u_gclip.xyz) + u_gclip.w)) * g.w;
    if (u_gtrans > 0.999) return g;
    vec4 f = u_gfallback * vec4(m, 0.0, 1.0);
    vec4 r = g;
    r.z = mix(0.0, g.z, clamp((u_gtrans - 0.2) / 0.8, 0.0, 1.0));
    r.xyw = mix(f.xyw, g.xyw, u_gtrans);
    return r;
  }`;

export const FIELD_VS = `
  attribute vec2 a_pos;
  uniform mat4 u_matrix;
  uniform float u_worldShift;
  uniform float u_cap;      // 0 = the normal world mesh; +1 / -1 = the north / south polar cap (globe only)
  varying vec2 v_merc;
  varying float v_cap;      // -1 off the caps; 0 at the cap's rim to 1 at the pole
  ${GLSL_PROJECT}
  void main() {
    if (u_cap != 0.0) {
      // Mercator ends at about 85.05 degrees; the globe shows the sphere beyond it. Here a_pos is
      // (longitude 0..1, distance from the rim to the pole 0..1), drawn only on a settled globe.
      if (u_globe < 0.5 || u_gtrans < 0.999) { v_merc = vec2(0.0); v_cap = -1.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      const float GPI = 3.1415926535897932;
      float lat = radians(u_cap * mix(85.051129, 90.0, a_pos.y));
      float lon = a_pos.x * GPI * 2.0 + GPI;
      vec3 p = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));
      vec4 g = u_gmatrix * vec4(p, 1.0);
      g.z = (1.0 - (dot(p, u_gclip.xyz) + u_gclip.w)) * g.w;
      v_merc = vec2(a_pos.x, u_cap > 0.0 ? 0.0 : 1.0);   // the rim row of the data
      v_cap = a_pos.y;
      gl_Position = g;
      return;
    }
    v_cap = -1.0;
    v_merc = a_pos;   // dataUV() takes fract(), so the shift need not travel
    gl_Position = projectWorld(vec2(a_pos.x + u_worldShift, a_pos.y));
  }`;

// Cubic B-spline interpolation of the raw texel bytes, done with four
// hardware-bilinear fetches. Plain bilinear shows the 0.25 degree grid as
// facets once you zoom in, and the 8-bit steps as bands; this is C2-smooth.
// Every layer is encoded linearly, so filtering the bytes then decoding is
// the same as filtering the values. Shared by the colour field and the contours.
export const GLSL_SMOOTH = `
  uniform vec2 u_texSize;
  vec4 sampleSmooth(sampler2D t, vec2 uv) {
    vec2 coord = uv * u_texSize - 0.5;
    vec2 i = floor(coord);
    vec2 f = coord - i;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
    vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
    vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
    vec2 w3 = f3 / 6.0;
    vec2 g0 = w0 + w1, g1 = w2 + w3;
    vec2 pA = (i - 1.0 + w1 / g0 + 0.5) / u_texSize;
    vec2 pB = (i + 1.0 + w3 / g1 + 0.5) / u_texSize;
    return g0.y * (g0.x * texture2D(t, vec2(pA.x, pA.y)) + g1.x * texture2D(t, vec2(pB.x, pA.y)))
         + g1.y * (g0.x * texture2D(t, vec2(pA.x, pB.y)) + g1.x * texture2D(t, vec2(pB.x, pB.y)));
  }`;

// Parts only some layers use are behind #ifdef, and fieldFlags() names the ones an item needs: a phone's
// graphics driver can take seconds to build the whole of it, and most views need none of the extras.
export const FIELD_FS = `
  precision highp float;
  ${GLSL_DECODE}
  ${GLSL_SMOOTH}
  uniform sampler2D u_now, u_next, u_ramp;
  uniform float u_blend, u_dlo, u_dhi, u_opacity;
  // Pattern overlay: 0 = plain colour fill, 1 = diagonal hatch, 2 = dots, drawn
  // only where the value is at or above u_thr. Sized in CSS pixels (u_dpr).
  uniform float u_pat, u_thr, u_dpr, u_patRamp;
  uniform vec3 u_patColor;
  // Hatch by class (u_pat 3): u_hLv are the class edges, u_hSp the line spacing in px inside each class,
  // so a higher class is hatched more densely. Below u_hLv.x nothing is drawn.
  uniform vec4 u_hLv, u_hSp;
  uniform vec3 u_hC0, u_hC1, u_hC2, u_hC3;   // line colour per class
  // Precipitation type (Synoptic overview). u_tmode: 0 = off; 1 = ECMWF ptype codes, each category drawn as it
  // is; 2 = no type in this run, so estimated from 2 m temperature (u_tmin / u_tmax / u_tgamma decode it);
  // 3 = two channels from the model's snowfall (R: snow share, G: freezing share, 0 for AIFS).
  // u_trmp has one ramp per category, one per row (see PTYPE_CLASSES), in 7 rows.
  uniform sampler2D u_tnow, u_tnext, u_trmp;
  uniform float u_tmode, u_tmin, u_tmax, u_tgamma;
#ifdef F_TYPE
  // ECMWF ptype code -> row of u_trmp; -1 where nothing falls.
  float typeRow(float code) {
    code = floor(code * 255.0 + 0.5);
    if (code < 0.5) return -1.0;
    if (code < 3.5 && code > 2.5) return 1.0;      // 3 freezing rain
    if (code > 4.5 && code < 5.5) return 2.0;      // 5 snow
    if (code > 5.5 && code < 6.5) return 3.0;      // 6 wet snow
    if (code > 6.5 && code < 7.5) return 4.0;      // 7 rain/snow mix
    if ((code > 7.5 && code < 8.5) || (code > 3.5 && code < 4.5) || (code > 8.5 && code < 9.5)) return 5.0;  // 8 ice pellets, 4, 9
    if (code > 11.5 && code < 12.5) return 6.0;    // 12 freezing drizzle
    return 0.0;                                    // 1 rain, 2, 10, 11
  }
  // The category of the cell the fragment is in: the four surrounding grid cells vote, weighted as in bilinear
  // interpolation, so edges between categories are smooth but codes are never averaged into a different one.
  // Dry cells do not vote. -1 if all four are dry.
  float pickType(sampler2D tex, vec2 uv) {
    vec2 p = uv * u_texSize - 0.5;
    vec2 i = floor(p), f = p - i;
    vec2 q0 = (i + 0.5) / u_texSize, q1 = (i + 1.5) / u_texSize;
    float r00 = typeRow(texture2D(tex, vec2(fract(q0.x), q0.y)).r);
    float r10 = typeRow(texture2D(tex, vec2(fract(q1.x), q0.y)).r);
    float r01 = typeRow(texture2D(tex, vec2(fract(q0.x), q1.y)).r);
    float r11 = typeRow(texture2D(tex, vec2(fract(q1.x), q1.y)).r);
    float w00 = (1.0 - f.x) * (1.0 - f.y) * step(-0.5, r00), w10 = f.x * (1.0 - f.y) * step(-0.5, r10);
    float w01 = (1.0 - f.x) * f.y * step(-0.5, r01),         w11 = f.x * f.y * step(-0.5, r11);
    float s00 = w00 + w10 * float(r10 == r00) + w01 * float(r01 == r00) + w11 * float(r11 == r00);
    float s10 = w10 + w00 * float(r00 == r10) + w01 * float(r01 == r10) + w11 * float(r11 == r10);
    float s01 = w01 + w00 * float(r00 == r01) + w10 * float(r10 == r01) + w11 * float(r11 == r01);
    float s11 = w11 + w00 * float(r00 == r11) + w10 * float(r10 == r11) + w01 * float(r01 == r11);
    float best = -1.0, bestScore = 0.0;
    if (w00 > 0.0 && s00 > bestScore) { best = r00; bestScore = s00; }
    if (w10 > 0.0 && s10 > bestScore) { best = r10; bestScore = s10; }
    if (w01 > 0.0 && s01 > bestScore) { best = r01; bestScore = s01; }
    if (w11 > 0.0 && s11 > bestScore) { best = r11; bestScore = s11; }
    return best;
  }
#endif
  // Height adjustment of the heat-stress layers (u_tc 0 = off). The forecast cell has the model's own
  // height (u_oro, from the IFS surface geopotential); the ground under this pixel has the real height
  // (u_dem, the AWS Terrarium tiles covering the view, composed by App.buildTerrainView). The pipeline
  // stores the value the cell would have 1000 m higher (G) and 1000 m lower (B), and the pixel is
  // interpolated between those and the raw value (R) by its own height difference. Heights are
  // filtered in metres, never as encoded bytes: the low byte wraps, and a filter would spike there.
  uniform sampler2D u_dem, u_oro;
  uniform float u_tc, u_tcMax;       // u_tcMax: the largest height difference (m) the adjustment applies
  uniform vec4 u_demRect;            // x0, y0, width, height of the DEM texture in mercator 0..1
  uniform vec2 u_demSize, u_oroSize;
#ifdef F_TC
  float terrariumAt(sampler2D t, vec2 size, vec2 texel) {
    vec3 c = texture2D(t, (texel + 0.5) / size).rgb * 255.0;
    return c.r * 256.0 + c.g + c.b / 256.0 - 32768.0;
  }
  // no-data and sea-floor texels are stored as R = 0 (about -32768 m): they count as 0 m when blended
  float landHeight(float h) { return h < -20000.0 ? 0.0 : h; }
  float heightAt(sampler2D t, vec2 size, vec2 p, float wrapX) {
    vec2 q = p - 0.5, i = floor(q), f = q - i;
    float x0 = i.x, x1 = i.x + 1.0;
    if (wrapX > 0.5) { x0 = mod(x0, size.x); x1 = mod(x1, size.x); }
    else { x0 = clamp(x0, 0.0, size.x - 1.0); x1 = clamp(x1, 0.0, size.x - 1.0); }
    float y0 = clamp(i.y, 0.0, size.y - 1.0), y1 = clamp(i.y + 1.0, 0.0, size.y - 1.0);
    float h00 = landHeight(terrariumAt(t, size, vec2(x0, y0))), h10 = landHeight(terrariumAt(t, size, vec2(x1, y0)));
    float h01 = landHeight(terrariumAt(t, size, vec2(x0, y1))), h11 = landHeight(terrariumAt(t, size, vec2(x1, y1)));
    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }
#endif
  varying vec2 v_merc;
  varying float v_cap;
  // The layer's value at a mercator position, with the height adjustment where it is on.
  float fieldValue(vec2 merc, float cap) {
    vec2 uv = dataUV(merc.x, merc.y);
    vec4 pxA = sampleSmooth(u_now,  uv);
    vec4 pxB = u_blend > 0.0 ? sampleSmooth(u_next, uv) : pxA;      // on a forecast step the next one is not needed
    float a = decodeValue(pxA);
    float b = decodeValue(pxB);
    float value = mix(a, b, u_blend);
#ifdef F_TC
    if (u_tc > 0.001 && cap < 0.0) {
      vec2 d = (merc - u_demRect.xy) / u_demRect.zw;
      // outside the composed tiles, and over sea or missing tiles: the raw forecast
      if (d.x >= 0.0 && d.x <= 1.0 && d.y >= 0.0 && d.y <= 1.0
          && terrariumAt(u_dem, u_demSize, floor(clamp(d, 0.0, 0.9999) * u_demSize)) > -20000.0) {
        float dz = heightAt(u_dem, u_demSize, d * u_demSize, 0.0) - heightAt(u_oro, u_oroSize, uv * u_oroSize, 1.0);
        float x = clamp(dz, -u_tcMax, u_tcMax) / 1000.0;
        float up = mix(applyRange(pxA.g), applyRange(pxB.g), u_blend);
        float down = mix(applyRange(pxA.b), applyRange(pxB.b), u_blend);
        value += u_tc * (x >= 0.0 ? (up - value) * x : (value - down) * x);
      }
    }
#endif
    return value;
  }
  // Class edges as thin lines in the colour of the class that ends there (u_useLines; u_lines holds up to four values, 0 = unused). The line is
  // drawn where the value is within half a line width of an edge, the width taken from how fast the
  // value changes over one screen pixel (u_px, in mercator units), measured by sampling one pixel
  // right and one down, as the contour layer does. Only pixels already near an edge pay for that.
  uniform float u_useLines, u_px, u_lineW;
  uniform vec4 u_lines;
#ifdef F_LINES
  // the edge value nearest to v (0 when there are no lines)
  float nearestEdge(float v) {
    float best = 0.0, bd = 1e9;
    if (u_lines.x > 0.5 && abs(v - u_lines.x) < bd) { bd = abs(v - u_lines.x); best = u_lines.x; }
    if (u_lines.y > 0.5 && abs(v - u_lines.y) < bd) { bd = abs(v - u_lines.y); best = u_lines.y; }
    if (u_lines.z > 0.5 && abs(v - u_lines.z) < bd) { bd = abs(v - u_lines.z); best = u_lines.z; }
    if (u_lines.w > 0.5 && abs(v - u_lines.w) < bd) { bd = abs(v - u_lines.w); best = u_lines.w; }
    return best;
  }
  float edgeLine(float value, vec2 merc, float cap) {
    if (u_useLines < 0.5) return 0.0;
    float near = abs(value - nearestEdge(value));
    if (near > 1.5) return 0.0;
    float vx = fieldValue(merc + vec2(u_px, 0.0), cap), vy = fieldValue(merc + vec2(0.0, u_px), cap);
    float grad = max(length(vec2(vx - value, vy - value)), 1e-4);
    float px = near / grad;                                  // distance to the nearest edge, in screen pixels
    return 1.0 - smoothstep(0.5 * u_lineW - 0.4, 0.5 * u_lineW + 0.4, px);
  }
#endif
  void main() {
    vec2 uv = dataUV(v_merc.x, v_merc.y);
    float value = fieldValue(v_merc, v_cap);
#ifdef F_CAP
    if (v_cap >= 0.0) {
      // Polar cap, beyond the data's mercator edge: start from the rim's own values and blur them
      // into the average of the whole rim circle, which is the single colour at the pole.
      float sum = 0.0;
      for (int i = 0; i < 24; i++) {
        vec2 q = dataUV(float(i) / 24.0, v_merc.y);
        sum += mix(decodeValue(sampleSmooth(u_now, q)), decodeValue(sampleSmooth(u_next, q)), u_blend);
      }
      value = mix(value, sum / 24.0, smoothstep(0.0, 0.85, v_cap));
    }
#endif
#ifdef F_PAT
    if (u_pat > 0.5) {
      float inside = smoothstep(u_thr - 0.03, u_thr + 0.03, value);
      if (inside < 0.01) discard;
      vec2 p = gl_FragCoord.xy / u_dpr;
      float m;
      vec3 hc = u_patColor;
      if (u_pat < 1.5 || u_pat > 2.5) {
        // 45 degree lines, 4 px apart (or by class), about 1.5 px wide, with a soft edge
        float sp = 4.0;
        if (u_pat > 2.5) {
          sp = u_hSp.x; hc = u_hC0;
          if (value >= u_hLv.y) { sp = u_hSp.y; hc = u_hC1; }
          if (value >= u_hLv.z) { sp = u_hSp.z; hc = u_hC2; }
          if (value >= u_hLv.w) { sp = u_hSp.w; hc = u_hC3; }
        }
        float d = abs(mod((p.x + p.y) * 0.7071, sp) - sp * 0.5);
        m = 1.0 - smoothstep(0.35, 0.95, sp * 0.5 - d);
      } else {
        // small dots on an 11 px grid; with u_patRamp the core takes the ramp's colour for
        // the value, inside a thin white edge so it reads on any background colour
        float r = length(mod(p, 11.0) - 5.5);
        float core = 1.0 - smoothstep(1.3, 1.7, r);
        m = 1.0 - smoothstep(1.9, 2.3, r);
        if (u_patRamp > 0.5) {
          vec3 rc = texture2D(u_ramp, vec2(clamp((value - u_dlo) / (u_dhi - u_dlo), 0.0, 1.0), 0.5)).rgb;
          gl_FragColor = vec4(mix(vec3(1.0), rc, core), m * inside * u_opacity);
          if (gl_FragColor.a < 0.01) discard;
          return;
        }
      }
      float al = m * inside;
      if (al < 0.01) discard;
      gl_FragColor = vec4(hc, al * u_opacity);
      return;
    }
#endif
    float t = clamp((value - u_dlo) / (u_dhi - u_dlo), 0.0, 1.0);
    vec4 c = texture2D(u_ramp, vec2(t, 0.5));
#ifdef F_TYPE
    if (u_tmode > 0.5) {
      if (u_tmode < 1.5) {
        // the category from the nearer of the two forecast steps; where it is dry or unknown, plain rain
        float row = u_blend < 0.5 ? pickType(u_tnow, uv) : pickType(u_tnext, uv);
        if (row > 0.5) c = texture2D(u_trmp, vec2(t, (row + 0.5) / 7.0));
      } else {
        vec4 tx = mix(sampleSmooth(u_tnow, uv), sampleSmooth(u_tnext, uv), u_blend);
        float frozen, freezing = 0.0;
        if (u_tmode < 2.5) {
          float tc = pow(clamp(tx.r, 0.0, 1.0), u_tgamma) * (u_tmax - u_tmin) + u_tmin;
          frozen = 1.0 - smoothstep(0.0, 3.0, tc);
        } else {
          frozen = clamp(tx.r, 0.0, 1.0);
          freezing = clamp(tx.g, 0.0, 1.0);
        }
        vec4 snow = texture2D(u_trmp, vec2(t, 2.5 / 7.0));
        vec4 sleet = texture2D(u_trmp, vec2(t, 4.5 / 7.0));
        vec4 frz = texture2D(u_trmp, vec2(t, 1.5 / 7.0));
        vec4 cold = frozen < 0.5 ? mix(c, sleet, frozen * 2.0) : mix(sleet, snow, (frozen - 0.5) * 2.0);
        c = mix(cold, frz, freezing);
      }
    }
#endif
    gl_FragColor = vec4(c.rgb, c.a * u_opacity);
#ifdef F_LINES
    if (u_useLines > 0.5 && v_cap < 0.0) {
      float line = edgeLine(value, v_merc, v_cap);
      // the colour of the class that ends at this edge: the ramp just below it (inside its last band)
      float edge = nearestEdge(value);
      vec3 lc = texture2D(u_ramp, vec2(clamp((edge - 0.2 - u_dlo) / (u_dhi - u_dlo), 0.0, 1.0), 0.5)).rgb;
      gl_FragColor = mix(gl_FragColor, vec4(lc, 1.0), line);
    }
#endif
  }`;

export function fieldFlags({ type, terrain, lines, pattern, cap }) {
  return [type && "F_TYPE", terrain && "F_TC", lines && "F_LINES", pattern && "F_PAT", cap && "F_CAP"].filter(Boolean);
}

// Can the globe view reach the ground beyond 85 degrees? Errs towards yes. The globe is seen from 1.5 screen
// heights above its surface, which sets how far round it the horizon lies.
export function polesInView(lat, zoom, heightPx) {
  const radius = 512 * Math.pow(2, zoom) / (2 * Math.PI);
  const horizon = Math.acos(radius / (radius + 1.5 * heightPx)) * 180 / Math.PI;
  return 90 - Math.abs(lat) < horizon + 5 + 5;
}

// Isolines of a scalar layer. The line width is set in screen pixels: the
// field's change per pixel is measured by sampling one pixel to the right and
// one down (u_px is a pixel in mercator units), not with fwidth(), which needs
// an extension under WebGL1 and is refused in ESSL 1.00 shaders under WebGL2.
// A line is drawn where the value is within half a line width of a multiple of
// u_interval; every u_major-th multiple gets the heavier width and colour.
// How far, in grid cells, the isobar field is blurred (see valueAt in the shader
// and valueGrid, which must agree so labels stay on their lines).
export const ISO_BLUR = 3;
export const CONTOUR_FS = `
  precision highp float;
  ${GLSL_DECODE}
  ${GLSL_SMOOTH}
  uniform sampler2D u_now, u_next, u_ramp;
  uniform float u_blend, u_interval, u_major, u_width, u_majorWidth, u_px, u_base;
  uniform float u_dlo, u_dhi, u_alpha, u_majorAlpha, u_shadow;
  uniform float u_vmin, u_useColor, u_useLevels;
  uniform vec4 u_levelW;              // line width in px for each of the four explicit values
  uniform vec4 u_levels;              // up to four explicit values to draw lines at (0 = unused)   // no line below u_vmin; a fixed line colour instead of the ramp's
  uniform vec3 u_color;
  varying vec2 v_merc;
  // The value minus u_base (a multiple of the heavy-line spacing, so the lines
  // do not move). float32 near 1010 hPa resolves only ~1e-4 hPa, about what
  // the field changes per pixel across the flat tropics, and the lines would
  // smear into bands; measured from the base the numbers stay small and exact.
  float relValue(vec4 px) {
    float unit = u_encoding == 1 ? (px.r * 255.0 * 256.0 + px.g * 255.0) / 65535.0 : px.r;
    return pow(clamp(unit, 0.0, 1.0), u_gamma) * (u_max - u_min) + (u_min - u_base);
  }
  // Bilinear done by hand on exact texel centres. The hardware filter weighs
  // the bytes with only 8 bits, which is ~0.003 hPa of noise: invisible in the
  // colour field, but over a flat pressure field zoomed in it breaks the line
  // into dashes. The wide blur below hides the facets bilinear would show.
  float relBilinear(sampler2D t, vec2 uv) {
    vec2 coord = uv * u_texSize - 0.5;
    vec2 i = floor(coord), f = coord - i;
    vec2 c = (i + 0.5) / u_texSize, o = 1.0 / u_texSize;
    float a = relValue(texture2D(t, c));
    float b = relValue(texture2D(t, c + vec2(o.x, 0.0)));
    float d = relValue(texture2D(t, c + vec2(0.0, o.y)));
    float e = relValue(texture2D(t, c + o));
    return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
  }
  float valueOne(vec2 uv) {
    return mix(relBilinear(u_now, uv), relBilinear(u_next, uv), u_blend);
  }
  // Averaged with four points ${ISO_BLUR} cells away (the same blur the label
  // tracing applies to its grid), so the lines are smooth curves and not the
  // grid-scale wobbles of the data. Sea-level pressure over high ground is the
  // worst case: the reduction multiplies every bit of terrain roughness.
  float valueAtUV(vec2 uv) {
    vec2 d = ${ISO_BLUR}.0 / u_texSize;
    return 0.2 * (valueOne(uv)
         + valueOne(uv + vec2(d.x, 0.0)) + valueOne(uv - vec2(d.x, 0.0))
         + valueOne(uv + vec2(0.0, d.y)) + valueOne(uv - vec2(0.0, d.y)));
  }
  // A line at one explicit value (not a multiple of a step), width px wide.
  float lineLevel(float v, float level, float width, float perPx) {
    if (level <= 0.0) return 0.0;
    float d = abs(v + u_base - level) / max(perPx, 1e-5);
    return 1.0 - smoothstep(max(width * 0.5 - 0.5, 0.0), width * 0.5 + 0.5, d);
  }
  float lineLevels(float v, vec4 w, float perPx) {
    return max(max(lineLevel(v, u_levels.x, w.x, perPx), lineLevel(v, u_levels.y, w.y, perPx)),
               max(lineLevel(v, u_levels.z, w.z, perPx), lineLevel(v, u_levels.w, w.w, perPx)));
  }
  float lineAt(float v, float step, float width, float perPx) {
    float d = abs(fract(v / step + 0.5) - 0.5) * step / max(perPx, 1e-5);  // pixels to the nearest line
    return 1.0 - smoothstep(max(width * 0.5 - 0.5, 0.0), width * 0.5 + 0.5, d);   // width px wide, one pixel of anti-aliasing centred on the edge
  }
  void main() {
    vec2 uv = dataUV(v_merc.x, v_merc.y);
    float v  = valueAtUV(uv);
    if (v + u_base < u_vmin) discard;
    // The change per pixel is the change per grid cell times the pixel's size in
    // cells. Differencing over one pixel instead loses the answer to rounding
    // (hardware filtering of the 16-bit bytes is only good to ~0.003 hPa), and
    // it showed as hairs along the lines when zoomed in on a flat field.
    vec2 cell = 1.0 / u_texSize;
    float gx = valueAtUV(uv + vec2(cell.x, 0.0)) - v;
    float gy = valueAtUV(uv + vec2(0.0, cell.y)) - v;
    // Data cells per pixel. x is linear in mercator (the texture spans 0..1), so do
    // not difference dataUV() there: its fract() jumps by a whole world on the one
    // pixel column whose neighbour crosses 180 degrees, which drew a straight
    // line down that meridian.
    vec2 pc = vec2(u_px * u_texSize.x, (dataUV(v_merc.x, v_merc.y + u_px).y - uv.y) * u_texSize.y);
    float perPx = abs(gx) * abs(pc.x) + abs(gy) * abs(pc.y);
    float minor = u_useLevels > 0.5 ? lineLevels(v, u_levelW, perPx) : lineAt(v, u_interval, u_width, perPx);
    float major = u_useLevels > 0.5 ? 0.0 : lineAt(v, u_interval * u_major, u_majorWidth, perPx);
    // Colour by the line's own value: back to absolute, through the ramp.
    float t = clamp((v + u_base - u_dlo) / (u_dhi - u_dlo), 0.0, 1.0);
    float a = max(minor * u_alpha, major * u_majorAlpha);
    // A soft dark halo just wider than the line, under it, so the line stays
    // readable over any background colour (u_shadow = its strength, 0 = none).
    float halo = u_shadow > 0.0
      ? (u_useLevels > 0.5 ? lineLevels(v, u_levelW + 1.8, perPx)
         : max(lineAt(v, u_interval, u_width + 1.8, perPx), lineAt(v, u_interval * u_major, u_majorWidth + 1.8, perPx))) * u_shadow
      : 0.0;
    float outA = a + halo * (1.0 - a);
    if (outA < 0.01) discard;
    vec3 col = u_useColor > 0.5 ? u_color : texture2D(u_ramp, vec2(t, 0.5)).rgb;
    gl_FragColor = vec4((col * a + vec3(0.03, 0.05, 0.1) * halo * (1.0 - a)) / outA, outA);
  }`;

// ---------------------------------------------------------------------------
// Layer 2: wind particles. Positions live in an RGBA8 texture, 16 bits per
// axis. Each frame one pass advects them into a second texture and the draw
// pass joins old to new with a line, which is the trail. Ping-pong rather than
// a screen-sized trail buffer, so trails do not smear when the map is panned.
// ---------------------------------------------------------------------------
// v_uv must land on the same texel the fragment writes to, or each update
// mirrors particle identity across the texture, the old/new pairing in the
// draw pass breaks, and the trails become long random lines.
// Copies the kept picture of the map onto the canvas, pixel for pixel (see WeatherLayer.startRest).
export const COPY_FS = `
  precision mediump float;
  uniform sampler2D u_tex;
  varying vec2 v_uv;
  void main() { gl_FragColor = texture2D(u_tex, v_uv); }`;

export const QUAD_VS = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() { v_uv = a_pos; gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }`;

// Wind over the real ground (the Mountain hiking streaks). The forecast's own wind is a 28 km average that does not see
// a mountain, so the streaks are bent by the slope of the AWS Terrarium elevation tiles (u_dem, composed by
// App.buildFlowDem): wind blowing up a slope is turned along it, round the barrier, and slowed in its lee. u_terr is
// 0 where there is no elevation texture yet. Heights are read as metres; R below 128 is sea or no data (0 m).
export const GLSL_TERRAIN_FLOW = `
  uniform sampler2D u_dem;
  uniform vec4 u_demRect;     // x0, y0, width, height of the elevation texture in mercator 0..1
  uniform vec2 u_demSize;
  uniform float u_terr, u_demPxM;
  float flowH(vec2 m) {
    vec2 d = (m - u_demRect.xy) / u_demRect.zw;
    if (d.x < 0.0 || d.x > 1.0 || d.y < 0.0 || d.y > 1.0) return -1.0e5;
    vec3 c = texture2D(u_dem, (floor(clamp(d, 0.0, 0.9999) * u_demSize) + 0.5) / u_demSize).rgb * 255.0;
    return c.r < 128.0 ? 0.0 : c.r * 256.0 + c.g + c.b / 256.0 - 32768.0;
  }
  // slope (m per m) towards east and north, over two distances, so a ridge and a whole massif both count
  vec2 flowSlope(vec2 m) {
    float perMerc = 40075016.0 * max(cos(radians(mercToLat(m.y))), 0.05);
    vec2 g = vec2(0.0);
    float base = max(2500.0, 2.5 * u_demPxM);
    for (int k = 0; k < 2; k++) {
      float D = base * (k == 0 ? 1.0 : 3.0), e = D / perMerc;
      float hE = flowH(m + vec2(e, 0.0)), hW = flowH(m - vec2(e, 0.0));
      float hN = flowH(m - vec2(0.0, e)), hS = flowH(m + vec2(0.0, e));
      if (min(min(hE, hW), min(hN, hS)) < -2.0e4) continue;
      g += vec2(hE - hW, hN - hS) / (2.0 * D) * 0.5;
    }
    return g;
  }
  vec2 terrainFlow(vec2 w, vec2 m) {
    if (u_terr <= 0.0) return w;
    vec2 g = flowSlope(m);
    float s = length(g);
    if (s < 0.015) return w;
    vec2 n = g / s, t = vec2(-n.y, n.x);
    float across = dot(w, n), along = dot(w, t);
    float block = clamp((s - 0.015) * 5.0, 0.0, 0.85) * u_terr;
    if (across > 0.0) {
      // up the slope: most of that part of the wind goes sideways instead, round the barrier
      float side = clamp(along / (0.35 * length(w) + 0.01) + 0.35, -1.0, 1.0);
      return t * (along + side * across * block * 0.85) + n * across * (1.0 - block);
    }
    return w * (1.0 - 0.3 * block);       // down the slope: sheltered
  }`;

export const UPDATE_FS = `
  precision highp float;
  ${GLSL_DECODE}
  ${GLSL_TERRAIN_FLOW}
  uniform float u_flow;       // 1 = the Mountain hiking streaks: terrain-bent wind, no compression of strong wind, smooth motion
  uniform sampler2D u_resid;  // flow only: what is left of the position below the 16-bit grid, 0 to 1 of a grid step per axis
  uniform float u_pass;       // flow only: 0 writes the position, 1 writes the leftover (the same sum is done in both passes)
  uniform sampler2D u_particles, u_now, u_next;
  uniform float u_blend, u_dt, u_rand, u_drop, u_dropExp;
  uniform float u_boost;      // share of the particles to respawn this frame because the view has grown
  uniform vec4 u_view;        // x0, y0, width, height of the area to keep filled, in world units; width 0 = the whole world
  varying vec2 v_uv;

  float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

  void main() {
    vec4 px = texture2D(u_particles, v_uv);
    // 16-bit per axis: high byte in r/b, low byte in g/a
    vec2 pos = vec2(px.r * 255.0 * 256.0 + px.g * 255.0,
                    px.b * 255.0 * 256.0 + px.a * 255.0) / 65535.0;
    if (u_flow > 0.5) pos += texture2D(u_resid, v_uv).rg / 65535.0;

    vec2 uv = dataUV(pos.x, pos.y);
    vec2 w = mix(decodeVector(texture2D(u_now, uv)), decodeVector(texture2D(u_next, uv)), u_blend);
    // Strong winds are compressed above 12 m/s, so a jet or the ring round a
    // deep low makes a streak a few times longer than a calm one, not ten.
    float sp = length(w);
    if (sp > 12.0 && u_flow < 0.5) w *= (12.0 + (sp - 12.0) * 0.35) / sp;
    if (u_flow > 0.5) w = terrainFlow(w, pos);

    float lat = mercToLat(pos.y);
    float lon = pos.x * 360.0 - 180.0;
    // metres per degree; the cos(lat) term is what stops particles sprinting
    // near the poles, and clamping it stops a divide by zero at the pole.
    float mPerDegLon = 111320.0 * max(cos(radians(lat)), 0.01);
    // The map is Mercator, which stretches everything by 1/cos(lat) on screen,
    // so the same wind drew a streak three times longer at 70 N than at the
    // equator. Scale the step down with latitude (not all the way: the polar
    // flow should still look a little livelier than the tropics).
    float k = max(cos(radians(lat)), 0.3);
    lon += w.x * u_dt * k / mPerDegLon;
    lat += w.y * u_dt * k / 110540.0;

    vec2 next = vec2(fract((lon + 180.0) / 360.0), latToMerc(lat));

    // Respawn a slice of the particles each frame, or they all drain into the
    // convergence zones and the map goes bald.
    float speed = length(w);
    // A particle lingers in slow air, so with one respawn rate the slow areas
    // fill up and the fast ones thin out. Respawning in proportion to 1/speed
    // makes the time spent in a place cancel out: even density everywhere.
    float dropChance = u_drop * pow(clamp(8.0 / max(speed, 0.7), 1.0, 10.0), u_dropExp);
    vec2 seed = v_uv * u_rand;
    bool lost = next.y < 0.002 || next.y > 0.998;
    bool inView = true;
    if (u_view.z > 0.0) {
      // Keep the particles where the map is being looked at: one that has left
      // the view is respawned quickly, and respawns land inside the view. The
      // particles are not shared out over the whole world, which at a regional
      // zoom would leave only a few of them on screen.
      float rx = fract(next.x - u_view.x), ry = next.y - u_view.y;
      inView = rx <= u_view.z && ry >= 0.0 && ry <= u_view.w;
      if (!inView) dropChance = max(dropChance, 0.08);
    }
    if (rand(seed + 5.1) < u_boost) dropChance = 1.0;
    if (rand(seed) < dropChance || lost) {
      if (u_view.z > 0.0) {
        next = vec2(fract(u_view.x + rand(seed + 1.3) * u_view.z), u_view.y + rand(seed + 2.7) * u_view.w);
      } else {
        next = vec2(rand(seed + 1.3), rand(seed + 2.7) * 0.92 + 0.04);
      }
    }

    // Zoomed far in, one step is smaller than the 16-bit grid. The streaks keep the leftover in a second texture
    // (u_resid), so a particle glides instead of hopping from one grid point to the next.
    vec2 qf = next * 65535.0;
    if (u_flow > 0.5 && u_pass > 0.5) { gl_FragColor = vec4(qf - floor(qf), 0.0, 1.0); return; }
    vec2 q = u_flow > 0.5 ? floor(qf) : floor(qf + 0.5);
    vec2 hi = floor(q / 256.0), lo = q - hi * 256.0;
    gl_FragColor = vec4(hi.x / 255.0, lo.x / 255.0, hi.y / 255.0, lo.y / 255.0);
  }`;

export const DRAW_VS = `
  precision highp float;
  attribute float a_index, a_end;
  uniform sampler2D u_old, u_new;
  uniform mat4 u_matrix;
  uniform float u_side, u_worldShift, u_jump, u_trail, u_minTrail, u_active, u_ff;
  // Optional tint: the colour of a ramp at the value of a 16-bit layer (sea-level
  // pressure) under the head of the streak, so a streak shows the isobar it is on.
  uniform sampler2D u_press, u_pramp;
  uniform float u_tint, u_pmin, u_pmax, u_pdlo, u_pdhi;
  uniform vec2 u_shift;       // extra pixels of offset, in clip units; draws a line twice as wide
  // u_flow = 1: the streak is drawn from the wind itself (bent by the terrain), a length in proportion to the speed
  // pointing back up the wind, instead of from the step the particle took, which is too small to see when zoomed in.
  uniform float u_flow, u_wblend, u_wmin, u_wmax, u_wgamma, u_perMs, u_minLen;
  uniform sampler2D u_wnow, u_wnext, u_newR;      // u_newR: the leftover below the 16-bit grid of the head position
  varying float v_end;
  varying vec3 v_tint;
  ${GLSL_PROJECT}
  const float PI = 3.1415926535897932;
  float mercToLat(float y) { return degrees(2.0 * atan(exp((1.0 - 2.0 * y) * PI)) - PI * 0.5); }
  ${GLSL_TERRAIN_FLOW}
  vec2 windAt(vec2 m) {
    vec2 uv = vec2(fract(m.x), (90.0 - mercToLat(m.y)) / 180.0);
    vec4 a = texture2D(u_wnow, uv), b = texture2D(u_wnext, uv);
    vec2 u = mix(a.rg, b.rg, u_wblend);
    return pow(clamp(u, 0.0, 1.0), vec2(u_wgamma)) * (u_wmax - u_wmin) + u_wmin;
  }

  vec2 unpack(vec4 px) {
    return vec2(px.r * 255.0 * 256.0 + px.g * 255.0,
                px.b * 255.0 * 256.0 + px.a * 255.0) / 65535.0;
  }
  void main() {
    vec2 uv = vec2(fract(a_index / u_side), floor(a_index / u_side) / u_side) + 0.5 / u_side;
    vec2 oldP = unpack(texture2D(u_old, uv));
    vec2 newP = unpack(texture2D(u_new, uv));
    if (u_flow > 0.5) newP += texture2D(u_newR, uv).rg / 65535.0;

    // A respawned particle, or one that has just crossed the antimeridian,
    // moved an impossible distance in one frame. Drawing its trail puts a line
    // right across the map, which is what a field of these looks like: a mess
    // of straight lines over the weather. Collapse the segment instead.
    // The step is scaled by the frame time (u_ff, 1 at 60 fps). Undo that for the
    // streak, or its length follows every hiccup in the frame rate and a busy GPU
    // makes the whole field flicker between long and short streaks.
    if (fract(a_index * 0.6180339887) >= u_active) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.5; v_end = 0.0; v_tint = vec3(0.0); return; }
    vec2 delta = (newP - oldP) / u_ff;
    bool teleported = u_flow < 0.5 && (abs(delta.x) > u_jump || abs(delta.y) > u_jump);

    // The head is where the particle is now; the tail is extrapolated back
    // along its last step. Speed is then free to be slow without the streak
    // shrinking to a dot.
    // Slow air would give a streak under a pixel long, which does not read as a
    // particle at all. Stretch it up to a minimum length, by at most 2x (more would exaggerate the rounding of a slow step to the 16-bit grid into axis-aligned streaks), so a
    // calm area still shows its flow. Fast winds are long enough already.
    float len = length(delta);
    float k = len > 0.0 ? min(max(u_trail, u_minTrail / len), u_trail * 2.0) : u_trail;
    vec2 tail = teleported ? newP : newP - delta * k;
    if (u_flow > 0.5) {
      vec2 w = terrainFlow(windAt(newP), newP);
      float sp = length(w);
      tail = newP - (sp > 0.01 ? vec2(w.x, -w.y) / sp : vec2(0.0)) * max(sp * u_perMs, u_minLen);
    }
    vec2 pos = a_end > 0.5 ? newP : tail;
    v_end = teleported ? 0.0 : a_end;
    gl_Position = projectWorld(vec2(pos.x + u_worldShift, pos.y));
    gl_Position.xy += u_shift * gl_Position.w;
    // Only a share of the particles is drawn: a fixed share of them is kept, by
    // index, so that zooming in does not pack every one of them into a small view.
    if (fract(a_index * 0.6180339887) >= u_active) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.5;
    v_tint = vec3(0.0);
    if (u_tint > 0.5) {
      vec2 duv = vec2(fract(newP.x), (90.0 - mercToLat(newP.y)) / 180.0);
      vec4 px = texture2D(u_press, duv);
      float value = (px.r * 255.0 * 256.0 + px.g * 255.0) / 65535.0 * (u_pmax - u_pmin) + u_pmin;
      v_tint = texture2D(u_pramp, vec2(clamp((value - u_pdlo) / (u_pdhi - u_pdlo), 0.0, 1.0), 0.5)).rgb;
    }
  }`;

export const DRAW_FS = `
  precision highp float;
  varying float v_end;
  varying vec3 v_tint;
  uniform float u_opacity, u_tint, u_halo, u_strong;
  uniform vec3 u_color, u_haloColor;
  uniform float u_haloA;
  uniform float u_mask;                  // 1 = the map is at rest (see WeatherLayer.startRest)
  uniform sampler2D u_full, u_base;
  uniform vec2 u_res;
  float open() {                         // 0 where a line or a label lies over the streaks
    if (u_mask < 0.5) return 1.0;
    vec2 q = gl_FragCoord.xy / u_res;
    vec3 d = abs(texture2D(u_full, q).rgb - texture2D(u_base, q).rgb);
    return 1.0 - smoothstep(0.03, 0.15, max(d.r, max(d.g, d.b)));
  }
  void main() {
    // Tinted streaks are coloured like the isobars and need more weight than the
    // plain pale or dark ones to stand out from the field underneath.
    float tail = u_tint > 0.5 || u_strong > 0.5 ? mix(0.2, 1.0, v_end) : mix(0.05, 0.75, v_end);
    if (u_halo > 0.5) { gl_FragColor = vec4(u_haloColor, u_haloA * u_opacity * tail * open()); return; }   // the light edge round a coloured streak
    gl_FragColor = vec4(u_tint > 0.5 ? v_tint : u_color, u_opacity * tail * open());
  }`;

export class WeatherLayer {
  constructor(app) {
    this.id = "weather";
    this.type = "custom";
    this.renderingMode = "2d";
    this.app = app;
    this.side = WIND_SIDE;        // 102,400 particles by default on desktop, 65,536 on touch devices (was 65,536 everywhere)
  }

  onAdd(map, gl) {
    this.map = map;
    this.gl = gl;
    // The layer is handed the context officially; the app needs it too, for
    // uploading data textures. Taking it from map.painter.context would be
    // reaching into MapLibre's internals.
    this.app.gl = gl;
    this.fields = new Map();      // flags -> program (see fieldFlags), built when first needed
    this.contourProg = null;
    this.rest = { key: "", state: "", on: false, pending: false, full: null, base: null, w: 0, h: 0, raf: 0, arg: null };
    map.on("render", () => this.startRest());
    this.ids = new WeakMap(); this.idCount = 0;
    for (const item of this.app.renderStack()) if (item.kind !== "particles") this.programFor(item, false);
    this.update = program(gl, QUAD_VS, UPDATE_FS);
    this.draw = program(gl, DRAW_VS, DRAW_FS);

    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1, 0,1, 1,0, 1,1]), gl.STATIC_DRAW);

    // The globe needs the world as many small triangles: one big quad would
    // stay flat. 96 x 96 cells is about 3.75 degrees of longitude per cell.
    const G = 96, mesh = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x0 = i / G, x1 = (i + 1) / G, y0 = j / G, y1 = (j + 1) / G;
      mesh.push(x0,y0, x1,y0, x0,y1, x0,y1, x1,y0, x1,y1);
    }
    this.mesh = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
    this.meshCount = G * G * 6;
    // Polar cap: a fan of rings from the mercator rim (t = 0) to the pole (t = 1).
    const CR = 8, cap = [];
    for (let j = 0; j < CR; j++) for (let i = 0; i < G; i++) {
      const x0 = i / G, x1 = (i + 1) / G, y0 = j / CR, y1 = (j + 1) / CR;
      cap.push(x0,y0, x1,y0, x0,y1, x0,y1, x1,y0, x1,y1);
    }
    this.capMesh = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.capMesh);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cap), gl.STATIC_DRAW);
    this.capCount = G * CR * 6;

    const n = this.side * this.side;
    const idx = new Float32Array(n * 4);          // two vertices per particle
    for (let i = 0; i < n; i++) {
      idx[i*4+0] = i; idx[i*4+1] = 0;
      idx[i*4+2] = i; idx[i*4+3] = 1;
    }
    this.indexBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.indexBuf);
    gl.bufferData(gl.ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.particleCount = n;

    const seed = new Uint8Array(n * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.floor(Math.random() * 256);
    this.posA = texture(gl, seed);
    this.posB = texture(gl, seed);
    const zero = new Uint8Array(n * 4);
    this.resA = texture(gl, zero);
    this.resB = texture(gl, zero);
    this.fbo = gl.createFramebuffer();
    this.ramps = {};
    this.last = performance.now();
  }

  programFor(item, cap) {
    if (item.kind === "contour") return this.contourProg || (this.contourProg = program(this.gl, FIELD_VS, CONTOUR_FS));
    const spec = this.app.manifest.layers[this.app.fieldSource(dataOf(item))];
    const flags = fieldFlags({ type: item.ptype, terrain: spec && spec.terrain && this.app.tcWanted(), lines: item.lines, pattern: item.pattern, cap });
    const key = flags.join();
    if (!this.fields.has(key)) this.fields.set(key, program(this.gl, FIELD_VS, flags.map((f) => `#define ${f}\n`).join("") + FIELD_FS));
    return this.fields.get(key);
  }

  // A number for an object (texture, stack item), so that a key can say "the same one as last frame".
  idOf(o) {
    if (!o) return 0;
    if (!this.ids.has(o)) this.ids.set(o, ++this.idCount);
    return this.ids.get(o);
  }

  // --- the map at rest --------------------------------------------------------
  // Only the streaks move while nobody touches the map, but MapLibre redraws a whole frame (every coastline,
  // border and label, and our colour layers) each time anything has to move. So once two frames in a row are the
  // same, two pictures are kept: `base`, the map up to and including the colour layers, and `full`, the finished
  // frame without streaks. MapLibre is then left alone, and each animation frame copies `full` and draws the
  // streaks over it, hidden where the two pictures differ, which is where lines and labels lie on top of them.
  // Any repaint by MapLibre (a move, a new tile, a blinking marker) ends the rest and may start a new one.

  // What the colour layers show, apart from the camera. A new input to them must be added here, or a map at rest
  // would not notice that it changed. null while something is still loading.
  stateKey(stack, frames, srcOf) {
    const app = this.app, parts = [app.tcWanted()];
    for (const item of stack) {
      if (item.kind === "particles") { parts.push(this.idOf(item), app.windOn); continue; }
      const fr = frames.get(srcOf.get(dataOf(item)));
      parts.push(this.idOf(item), this.idOf(fr.spec), this.idOf(fr.now), fr.blend, fr.blend ? this.idOf(fr.next) : 0);
      if (item.ptype) { const t = frames.get(app.typeSource()); parts.push(this.idOf(t.now), this.idOf(t.next), t.blend); }
      if (fr.spec.terrain) parts.push(this.idOf(app.tcDem), this.idOf(app.tcDem && app.tcDem.tex), this.idOf(app.tcOro), app.tcMaxM());
    }
    return parts.join();
  }

  cameraKey(arg, matrix, globe, shifts) {
    const gl = this.gl, pd = globe ? arg.defaultProjectionData : null;
    const parts = [gl.drawingBufferWidth, gl.drawingBufferHeight, this.map.getZoom(), shifts.join("/"), Array.from(matrix).join("/")];
    if (pd) parts.push(Array.from(pd.fallbackMatrix).join("/"), Array.from(pd.clippingPlane).join("/"), pd.projectionTransition);
    return parts.join();
  }

  // Lines and labels can be told from the map under them by comparing the two pictures; a see-through sheet over
  // everything (satellite, radar, relief, night shade) cannot, so with one of those on the map keeps drawing whole frames.
  coveredBySheet() {
    const m = this.map, z = m.getZoom(), order = m.getLayersOrder();
    return order.slice(order.indexOf(this.id) + 1).some((id) => {
      const l = m.getLayer(id);
      if (!l || ["line", "symbol", "circle"].includes(l.type)) return false;
      if (l.type !== "custom" && m.getLayoutProperty(id, "visibility") === "none") return false;
      if (id.startsWith("heat-area") && this.app.preset !== "heat") return false;      // always there, empty in the other views
      return z >= (l.minzoom || 0) && z < (l.maxzoom || 99);
    });
  }

  // Copies what is on the canvas now into a texture.
  grab(name) {
    const gl = this.gl, c = this.rest, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    if (c.w !== w || c.h !== h) {
      for (const k of ["full", "base"]) { if (c[k]) gl.deleteTexture(c[k]); c[k] = null; }
      c.w = w; c.h = h;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (c[name]) {
      gl.bindTexture(gl.TEXTURE_2D, c[name]);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
      return;
    }
    c[name] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, c[name]);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, w, h, 0);
  }

  // MapLibre has just finished a frame. If render() left the streaks out of it, keep it and take over from here
  // (the first streaks go on in this same frame, so they never blink).
  startRest() {
    const c = this.rest;
    if (!c.pending) return;
    c.pending = false; c.on = true;
    if (c.arg.particles) { this.grab("full"); this.drawRest(); }
    if (!c.raf) c.raf = requestAnimationFrame(() => this.restTick());
  }

  restTick() {
    const c = this.rest, app = this.app;
    c.raf = 0;
    if (!c.on || this.gl.isContextLost()) return;
    const got = this.gatherFrames(app.renderStack());        // also asks for pictures that are wanted next
    if (app.playing || !got || this.stateKey(got.stack, got.frames, got.srcOf) !== c.state) {
      c.on = false; this.map.triggerRepaint();
      return;
    }
    if (c.arg.particles) this.drawRest();
    c.raf = requestAnimationFrame(() => this.restTick());
  }

  drawRest() {
    const gl = this.gl, c = this.rest, { arg, matrix, globe, shifts } = c.arg;
    if (gl.drawingBufferWidth !== c.w || gl.drawingBufferHeight !== c.h) return;      // resized: MapLibre is about to redraw
    const stack = this.app.renderStack(), pItem = stack.find((i) => i.kind === "particles");
    const windFrame = this.windFrameFor(pItem);
    if (!windFrame) return;
    this.watchSpeed();
    // MapLibre resets its own record of the GL state at the start of each of its frames, so nothing is put back here.
    if (gl.bindVertexArray) gl.bindVertexArray(null);
    for (const k of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.BLEND]) gl.disable(k);
    gl.colorMask(true, true, true, true);
    gl.blendEquation(gl.FUNC_ADD);
    if (!this.copyProg) this.copyProg = program(gl, QUAD_VS, COPY_FS);
    const f = this.copyProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, c.w, c.h);
    gl.useProgram(f.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(f.loc.a_pos);
    gl.vertexAttribPointer(f.loc.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, c.full);
    gl.uniform1i(f.loc.u_tex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.drawParticles(arg, matrix, globe, shifts, pItem, windFrame, true);
    gl.activeTexture(gl.TEXTURE0);
  }

  windFrameFor(pItem) {
    return pItem && (pItem.layer === "chiwind" || this.app.windOn) ? this.app.currentFrame(pItem.layer) : null;
  }

  // A device that cannot keep up gets less to draw (quality.js). Resizing inside a render is not safe, so afterwards.
  watchSpeed() {
    if (this.app.quality.frame(performance.now())) setTimeout(() => this.app.applyQuality(), 0);
  }

  // The pictures this frame's colour layers need, or null while one is still on its way.
  gatherFrames(stack) {
    const app = this.app, frames = new Map();
    const srcOf = new Map();         // data layer -> the PNG that colours it this frame (see App.shadeFrame)
    for (const item of stack) {
      if (item.kind === "particles") continue;
      const d = dataOf(item);
      if (srcOf.has(d)) continue;
      const sf = app.shadeFrame(d);
      if (!sf) return null;
      srcOf.set(d, sf.src);
      if (!frames.has(sf.src)) frames.set(sf.src, sf.fr);
      if (item.ptype) {
        const tsrc = app.typeSource();
        if (!frames.has(tsrc)) {
          const tf = app.currentFrame(tsrc);
          if (!tf) return null;
          frames.set(tsrc, tf);
        }
      }
    }
    return { stack, frames, srcOf };
  }

  ramp(name) {
    if (!this.ramps[name]) {
      const r = RAMPS[name];
      this.ramps[name] = rampTexture(this.gl, r.stops, r.display);
    }
    return this.ramps[name];
  }

  typeRamps() {
    if (!this.typeRampTex) this.typeRampTex = rampTexture(this.gl, null, RAMPS.precip.display,
      PTYPE_CLASSES.map((c) => c.stops || RAMPS.precip.stops));
    return this.typeRampTex;
  }

  bindDecode(loc, spec) {
    const gl = this.gl;
    gl.uniform1i(loc.u_encoding, ENCODING_ID[spec.encoding]);
    gl.uniform1f(loc.u_min, spec.min);
    gl.uniform1f(loc.u_max, spec.max);
    gl.uniform1f(loc.u_gamma, spec.gamma || 1.0);
  }

  // MapLibre 4 passes the matrix itself; MapLibre 5 passes an options object.
  // Order matters: defaultProjectionData.mainMatrix is the one that takes
  // spherical mercator 0..1 to clip space. modelViewProjectionMatrix is a
  // different space and silently puts the quad off screen, which looks exactly
  // like "the data failed to load".
  static matrixOf(arg) {
    if (!arg) return null;
    if (ArrayBuffer.isView(arg) || Array.isArray(arg)) return arg;
    return (arg.defaultProjectionData && arg.defaultProjectionData.mainMatrix)
        || arg.modelViewProjectionMatrix
        || null;
  }

  // Hand the vertex shader the projection: on the globe, the globe matrix,
  // clipping plane and the flat/globe blend factor (the flat matrix is set by
  // the caller).
  setProjection(loc, arg, globe) {
    const gl = this.gl;
    gl.uniform1f(loc.u_globe, globe ? 1 : 0);
    if (!globe) return;
    const pd = arg.defaultProjectionData;
    gl.uniformMatrix4fv(loc.u_gmatrix, false, pd.mainMatrix);
    gl.uniformMatrix4fv(loc.u_gfallback, false, pd.fallbackMatrix);
    gl.uniform4fv(loc.u_gclip, pd.clippingPlane);
    gl.uniform1f(loc.u_gtrans, pd.projectionTransition);
  }

  render(gl, arg) {
    const matrix = WeatherLayer.matrixOf(arg);
    if (!matrix) {
      if (!this.warned) { console.error("no projection matrix from MapLibre"); this.warned = true; }
      return;
    }
    const app = this.app;
    // Everything the stack draws must be on the GPU before anything is drawn,
    // or a preset would flash half-built while scrubbing. Particles are the
    // exception: they are decoration and never hold the picture up.
    const stack = app.renderStack();
    // MapLibre tells a custom layer which projection it is drawing for.
    const globe = !!(arg.shaderData && arg.shaderData.variantName === "globe" && arg.defaultProjectionData);
    const rest = this.rest;
    rest.on = rest.pending = false;                    // MapLibre is drawing: see below whether the map can rest after this frame
    const got = this.gatherFrames(stack);
    if (!got) {                                        // an arriving picture asks for a repaint itself; this is for one that failed
      clearTimeout(this.retry); this.retry = setTimeout(() => this.map.triggerRepaint(), 500);
      return;
    }
    const { frames, srcOf } = got;
    // First weather frame is ready: now it is safe to start on the boundaries.
    // Deferred, because adding layers from inside a render callback is not.
    if (app.boundariesPending) {
      app.boundariesPending = false;
      setTimeout(() => app.addBoundaries(), 0);
    }
    // ?radar=1 in the URL turns radar on before the map exists to add layers
    // to; this is the first point after load where it is safe to do so.
    if (app.radarOn && !app.radarLoaded && !app.radarLoading) {
      setTimeout(() => app.loadRadarLayers(), 0);
    }
    if (app.satOn && !app.satLoaded && !app.satLoading) {
      setTimeout(() => app.loadSatellite(), 0);
    }
    if (app.mjoOn && !app.mjoLoaded && !app.mjoLoading) {
      setTimeout(() => app.loadMjo(), 0);
    }
    const shifts = globe ? [0] : app.worldShifts();   // the sphere has one world
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const caps = globe && polesInView(this.map.getCenter().lat, this.map.getZoom(), this.map.getCanvas().clientHeight);
    const state = this.stateKey(stack, frames, srcOf), key = `${this.cameraKey(arg, matrix, globe, shifts)}|${state}`;
    const same = key === rest.key;
    rest.key = key; rest.state = state;
    for (const item of stack) {
      if (item.kind === "particles") continue;
      const { spec, now, next, blend } = frames.get(srcOf.get(dataOf(item)));
      const isContour = item.kind === "contour";
      const f = this.programFor(item, caps);
      gl.useProgram(f.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, globe ? this.mesh : this.quad);
      gl.enableVertexAttribArray(f.loc.a_pos);
      gl.vertexAttribPointer(f.loc.a_pos, 2, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(f.loc.u_matrix, false, matrix);
      this.setProjection(f.loc, arg, globe);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, now);
      gl.uniform1i(f.loc.u_now, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, next);
      gl.uniform1i(f.loc.u_next, 1);
      this.bindDecode(f.loc, spec);
      gl.uniform2f(f.loc.u_texSize, app.manifest.grid.width, app.manifest.grid.height);
      gl.uniform1f(f.loc.u_blend, blend);
      if (isContour) {
        const interval = app.contourInterval(item);
        gl.uniform1f(f.loc.u_interval, interval);
        gl.uniform1f(f.loc.u_major, item.heavy / interval);
        // Thinner isobars (and a lighter shadow) when the whole world is in view.
        const zs = Math.min(1, Math.max(0.55, 0.55 + 0.45 * (this.map.getZoom() - 1.5) / 2));
        gl.uniform1f(f.loc.u_width, item.width * zs);
        gl.uniform1f(f.loc.u_majorWidth, item.majorWidth * zs);
        gl.uniform1f(f.loc.u_base, Math.round(spec.min / item.heavy) * item.heavy);
        gl.uniform1f(f.loc.u_px, 1 / (512 * Math.pow(2, this.map.getZoom())));
        const ramp = RAMPS[item.ramp];
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.ramp(item.ramp));
        gl.uniform1i(f.loc.u_ramp, 2);
        gl.uniform1f(f.loc.u_dlo, ramp.display[0]);
        gl.uniform1f(f.loc.u_dhi, ramp.display[1]);
        gl.uniform1f(f.loc.u_vmin, item.minValue != null ? item.minValue : -1e9);
        gl.uniform1f(f.loc.u_useColor, item.color ? 1 : 0);
        gl.uniform1f(f.loc.u_useLevels, item.levels ? 1 : 0);
        if (item.levels) gl.uniform4f(f.loc.u_levels, item.levels[0] || 0, item.levels[1] || 0, item.levels[2] || 0, item.levels[3] || 0);
        const lw = item.levelWidths || [item.width, item.width, item.width, item.width];     // one width per level, or the same for all
        gl.uniform4f(f.loc.u_levelW, lw[0] * zs, lw[1] * zs, lw[2] * zs, lw[3] * zs);
        if (item.color) gl.uniform3f(f.loc.u_color, item.color[0] / 255, item.color[1] / 255, item.color[2] / 255);
        gl.uniform1f(f.loc.u_alpha, item.alpha);
        gl.uniform1f(f.loc.u_majorAlpha, item.majorAlpha);
        gl.uniform1f(f.loc.u_shadow, (item.shadow || 0) * zs);
      } else {
        const ramp = RAMPS[item.ramp];
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.ramp(item.ramp));
        gl.uniform1i(f.loc.u_ramp, 2);
        gl.uniform1f(f.loc.u_dlo, ramp.display[0]);
        gl.uniform1f(f.loc.u_dhi, ramp.display[1]);
        gl.uniform1f(f.loc.u_opacity, item.opacity != null ? item.opacity : ramp.opacity);
        app.bindTerrainCorrection(gl, f.loc, spec);
        gl.uniform1f(f.loc.u_useLines, item.lines ? 1 : 0);
        if (item.lines) {
          gl.uniform4f(f.loc.u_lines, item.lines[0] || 0, item.lines[1] || 0, item.lines[2] || 0, item.lines[3] || 0);
          gl.uniform1f(f.loc.u_px, 1 / (512 * Math.pow(2, this.map.getZoom())));
          gl.uniform1f(f.loc.u_lineW, 0.9);
        }
        if (item.ptype) {
          const tf = frames.get(app.typeSource());
          gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tf.now);
          gl.uniform1i(f.loc.u_tnow, 3);
          gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tf.next);
          gl.uniform1i(f.loc.u_tnext, 4);
          gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.typeRamps());
          gl.uniform1i(f.loc.u_trmp, 5);
          gl.uniform1f(f.loc.u_tmode, app.typeMode());
          gl.uniform1f(f.loc.u_tmin, tf.spec.min);
          gl.uniform1f(f.loc.u_tmax, tf.spec.max);
          gl.uniform1f(f.loc.u_tgamma, tf.spec.gamma || 1.0);
        } else {
          gl.uniform1f(f.loc.u_tmode, 0);
        }
        const pat = item.pattern;
        gl.uniform1f(f.loc.u_pat, pat ? (pat.type === "dots" ? 2 : pat.type === "classes" ? 3 : 1) : 0);
        if (pat && pat.type === "classes") {
          const lv = pat.levels, sp = pat.spacing;
          gl.uniform4f(f.loc.u_hLv, lv[0], lv[1], lv[2], lv[3]);
          gl.uniform4f(f.loc.u_hSp, sp[0], sp[1], sp[2], sp[3]);
          pat.colors.forEach((c, n) => gl.uniform3f(f.loc["u_hC" + n], c[0] / 255, c[1] / 255, c[2] / 255));
        }
        if (pat) {
          gl.uniform1f(f.loc.u_thr, pat.threshold);
          gl.uniform1f(f.loc.u_patRamp, pat.byValue ? 1 : 0);
          gl.uniform1f(f.loc.u_dpr, this.map.getPixelRatio());
          if (pat.color) gl.uniform3f(f.loc.u_patColor, pat.color[0] / 255, pat.color[1] / 255, pat.color[2] / 255);
        }
      }
      gl.uniform1f(f.loc.u_cap, 0);
      for (const shift of shifts) {
        gl.uniform1f(f.loc.u_worldShift, shift);
        gl.drawArrays(gl.TRIANGLES, 0, globe ? this.meshCount : 6);
      }
      if (caps && !isContour) {             // fill the poles, which the flat-map mesh does not reach
        gl.bindBuffer(gl.ARRAY_BUFFER, this.capMesh);
        gl.vertexAttribPointer(f.loc.a_pos, 2, gl.FLOAT, false, 0, 0);
        gl.uniform1f(f.loc.u_worldShift, 0);
        const culled = gl.isEnabled(gl.CULL_FACE);     // the north cap is wound the other way round
        if (culled) gl.disable(gl.CULL_FACE);
        for (const side of [1, -1]) {
          gl.uniform1f(f.loc.u_cap, side);
          gl.drawArrays(gl.TRIANGLES, 0, this.capCount);
        }
        if (culled) gl.enable(gl.CULL_FACE);
        gl.uniform1f(f.loc.u_cap, 0);
      }
    }

    // --- particles, only where there is a vector field ---------------------
    const pItem = stack.find((i) => i.kind === "particles");
    const windFrame = this.windFrameFor(pItem);
    if (same && !app.playing && (!windFrame || !this.coveredBySheet())) {
      if (windFrame) this.grab("base");
      rest.arg = { arg, matrix, globe, shifts, particles: !!windFrame };
      rest.pending = true;                             // startRest() takes over when MapLibre has finished this frame
      gl.activeTexture(gl.TEXTURE0);
      return;
    }
    if (windFrame) { this.watchSpeed(); this.drawParticles(arg, matrix, globe, shifts, pItem, windFrame, false); }
    this.finish(gl);
  }

  // `masked`: over the kept picture of the map at rest, so hidden where lines and labels lie above the streaks.
  drawParticles(arg, matrix, globe, shifts, pItem, windFrame, masked) {
    const app = this.app, gl = this.gl;
    const nowMs = performance.now();
    const dt = Math.min(0.05, (nowMs - this.last) / 1000);
    // A repaint a few milliseconds after the last one (the map redraws for other
    // reasons too) would move the particles by almost nothing, and the streak,
    // which is that movement, would shrink to a dot for a frame: a flicker. Draw
    // the last step again instead, and let the time add up to the next real one.
    const advance = dt >= 0.004 || !this.stepped;
    if (advance) { this.last = nowMs; this.stepped = true; }

    // advect into posB
    const u = this.update;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.posB, 0);
    gl.viewport(0, 0, this.side, this.side);
    gl.disable(gl.BLEND);
    gl.useProgram(u.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(u.loc.a_pos);
    gl.vertexAttribPointer(u.loc.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.posA);
    gl.uniform1i(u.loc.u_particles, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, windFrame.now);
    gl.uniform1i(u.loc.u_now, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, windFrame.next);
    gl.uniform1i(u.loc.u_next, 2);
    this.bindDecode(u.loc, windFrame.spec);
    gl.uniform1f(u.loc.u_blend, windFrame.blend);
    const flow = !!pItem.flow && !globe;
    const dem = flow && !pItem.noTerrain && this.app.flowDemFor(pItem);   // noTerrain: upper-air wind does not bend round mountains
    gl.uniform1f(u.loc.u_flow, pItem.flow ? 1 : 0);
    this.bindFlowDem(u.loc, dem);

    // Trail length is a display choice, not a physical one. Pick how many
    // pixels a reference wind should cover in a frame and work backwards, so
    // the trails look the same at every zoom instead of vanishing when you
    // zoom out and streaking when you zoom in.
    const TRAIL_PX = WIND_PX_PER_FRAME * WIND_SPEED * (pItem.length || 1), V_REF = 10;   // a preset can ask for longer, faster streaks  // px moved per frame at 10 m/s
    const pxPerMercator = 512 * Math.pow(2, this.map.getZoom());
    // Zoomed out, features such as a low-pressure centre are small on screen, so
    // a fixed-pixel streak straightens and stretches the flow: shorten it with zoom.
    const zoomScale = Math.min(1, Math.max(0.45, 0.45 + 0.55 * (this.map.getZoom() - 1.5) / 2.5));
    const stepMercator = TRAIL_PX * zoomScale / pxPerMercator;
    const frameFactor = Math.min(3, dt * 60);     // keep real-time speed steady
    // metres per mercator unit at the equator, so m/s becomes mercator/second
    gl.uniform1f(u.loc.u_dt, (stepMercator * 4.0075e7 / V_REF) * frameFactor * (pItem.speedUp || 1));   // speedUp: a preset whose wind is only a few m/s
    gl.uniform1f(u.loc.u_rand, Math.random() + 1.0);
    // Respawn rate per frame. Lower than it was because particles now move
    // several times slower: at the old rate they were replaced before they had
    // travelled far enough to trace a streamline.
    gl.uniform1f(u.loc.u_drop, (pItem.flow ? 0.005 : 0.0015) * (pItem.dropScale || 1));   // the streaks are respawned faster, or they bunch up in bands
    gl.uniform1f(u.loc.u_dropExp, WIND_SLOW_DROP_EXP);
    // Where to keep the particles. Zoomed out to the whole world, or on the globe,
    // they are spread over all of it; otherwise over the map view plus a margin,
    // and only as many of them are drawn as that view needs.
    let view = [0, 0, 0, 0], active = 1;
    // Flow streaks: sparse when zoomed out (an eighth of the density at zoom 3 as at zoom 8, a third at 5, or the map is a hash of lines).
    const flowDensity = (pItem.dense || 1) * WIND_VIEW_DENSITY * (0.12 + 0.88 * Math.pow(Math.min(1, Math.max(0, (this.map.getZoom() - 3) / 5)), 1.5));
    if (!globe) {
      const b = this.map.getBounds(), cv = this.map.getCanvas();
      const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + Math.min(85, Math.max(-85, lat)) * Math.PI / 360)) / Math.PI) / 2;
      const w = (b.getEast() - b.getWest()) / 360, h = mercY(b.getSouth()) - mercY(b.getNorth());
      const cover = w * h;                         // share of the world on screen
      if (w < 0.9 && cover < 0.7) {
        const m = 0.2;                             // margin, so panning does not reveal empty ground
        view = [(b.getWest() + 180) / 360 - w * m, mercY(b.getNorth()) - h * m, w * (1 + 2 * m), h * (1 + 2 * m)];
        // Particles live between 0.04 and 0.96 (about 84 degrees). Cut the area to that
        // here: clamping each respawn instead would pile them all on the edge line.
        const top = Math.max(view[1], 0.04), bottom = Math.min(view[1] + view[3], 0.96);
        view[1] = top; view[3] = Math.max(bottom - top, 0.02);
        const wanted = pItem.flow ? flowDensity * cv.clientWidth * cv.clientHeight
          : Math.max(WIND_VIEW_DENSITY * cv.clientWidth * cv.clientHeight, this.side * this.side * cover);
        active = Math.min(1, wanted * (1 + 2 * m) * (1 + 2 * m) / (this.side * this.side));
      } else if (pItem.flow) {
        active = Math.min(1, flowDensity * cv.clientWidth * cv.clientHeight / (this.side * this.side));
      }
    }
    // When the view grows (zooming out) the particles are still packed into the
    // smaller area they were kept in, and the new ground is empty. Respawn the
    // share that has to move for them to spread evenly over the new area; for a
    // smooth zoom this is a small share each frame, for a sudden one most of them.
    const viewArea = view[2] * view[3];
    let boost = 0;
    if (viewArea > 0 && this.prevViewArea > 0 && viewArea > this.prevViewArea * 1.02) boost = Math.min(0.9, 1 - this.prevViewArea / viewArea);
    if (advance) this.prevViewArea = viewArea;
    gl.uniform1f(u.loc.u_boost, boost);
    gl.uniform4fv(u.loc.u_view, view);
    if (advance) {
      gl.uniform1f(u.loc.u_pass, 0);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.resA);
      gl.uniform1i(u.loc.u_resid, 3);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      if (pItem.flow) {                    // the same step again, written to the leftover texture
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.resB, 0);
        gl.uniform1f(u.loc.u_pass, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const size = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    gl.viewport(0, 0, size[0], size[1]);

    // draw trails, repeated across the copies of the world that are on screen
    const d = this.draw;
    gl.useProgram(d.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.indexBuf);
    gl.enableVertexAttribArray(d.loc.a_index);
    gl.vertexAttribPointer(d.loc.a_index, 1, gl.FLOAT, false, 8, 0);
    gl.enableVertexAttribArray(d.loc.a_end);
    gl.vertexAttribPointer(d.loc.a_end, 1, gl.FLOAT, false, 8, 4);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, advance ? this.posA : this.posB);
    gl.uniform1i(d.loc.u_old, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, advance ? this.posB : this.posA);
    gl.uniform1i(d.loc.u_new, 1);
    gl.uniformMatrix4fv(d.loc.u_matrix, false, matrix);
    this.setProjection(d.loc, arg, globe);
    gl.uniform1f(d.loc.u_side, this.side);
    gl.uniform1f(d.loc.u_mask, masked ? 1 : 0);
    gl.uniform1i(d.loc.u_full, 8); gl.uniform1i(d.loc.u_base, 9);
    if (masked) {
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, this.rest.full);
      gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, this.rest.base);
      gl.uniform2f(d.loc.u_res, this.rest.w, this.rest.h);
    }
    gl.uniform1f(d.loc.u_opacity, pItem.opacity != null ? pItem.opacity : 1.0);
    gl.uniform3fv(d.loc.u_color, pItem.ink || (this.app.lightBase() ? [0.04, 0.05, 0.09] : [1, 1, 1]));   // dark streaks on a white map; a preset can set its own ink
    gl.uniform1f(d.loc.u_strong, pItem.strong ? 1 : 0);
    gl.uniform1f(d.loc.u_trail, WIND_TRAIL_STEPS);
    gl.uniform1f(d.loc.u_active, active);
    if (advance) this.lastFF = Math.max(frameFactor, 0.05);
    gl.uniform1f(d.loc.u_ff, this.lastFF || 1);
    gl.uniform1f(d.loc.u_minTrail, WIND_MIN_TRAIL_PX * zoomScale / pxPerMercator);
    // Flow streaks: a length in proportion to the wind speed (pixels per m/s), the same on screen at every zoom
    // from 5 up, shorter when zoomed far out like the other streaks.
    gl.uniform1f(d.loc.u_flow, pItem.flow ? 1 : 0);
    gl.uniform3fv(d.loc.u_haloColor, pItem.haloInk || [1, 1, 1]);
    gl.uniform1f(d.loc.u_haloA, pItem.haloAlpha != null ? pItem.haloAlpha : 0.4);
    if (pItem.flow) {
      const lenZoom = zoomScale * (0.55 + 0.45 * Math.min(1, Math.max(0, (this.map.getZoom() - 3) / 4)));   // shorter still when zoomed out
      gl.uniform1f(d.loc.u_perMs, (pItem.pxPerMs || 2.4) * lenZoom / pxPerMercator);
      gl.uniform1f(d.loc.u_minLen, (pItem.minPx || 4) * lenZoom / pxPerMercator);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, windFrame.now);
      gl.uniform1i(d.loc.u_wnow, 5);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, windFrame.next);
      gl.uniform1i(d.loc.u_wnext, 6);
      gl.uniform1f(d.loc.u_wblend, windFrame.blend);
      gl.uniform1f(d.loc.u_wmin, windFrame.spec.min);
      gl.uniform1f(d.loc.u_wmax, windFrame.spec.max);
      gl.uniform1f(d.loc.u_wgamma, windFrame.spec.gamma || 1.0);
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, advance ? this.resB : this.resA);
      gl.uniform1i(d.loc.u_newR, 7);
      this.bindFlowDem(d.loc, dem);
    }
    // Colour by pressure when the preset asks for it and the frame is ready.
    const tintFrame = pItem.tint && app.currentFrame(pItem.tint.layer);
    gl.uniform1f(d.loc.u_tint, tintFrame ? 1 : 0);
    if (tintFrame) {
      const ramp = RAMPS[pItem.tint.ramp];
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tintFrame.now);
      gl.uniform1i(d.loc.u_press, 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.ramp(pItem.tint.ramp));
      gl.uniform1i(d.loc.u_pramp, 3);
      gl.uniform1f(d.loc.u_pmin, tintFrame.spec.min);
      gl.uniform1f(d.loc.u_pmax, tintFrame.spec.max);
      gl.uniform1f(d.loc.u_pdlo, ramp.display[0]);
      gl.uniform1f(d.loc.u_pdhi, ramp.display[1]);
    }
    // Well above the fastest legitimate step (a 50 m/s wind is 5x the
    // reference), far below a respawn or a wrap, which are 0.3 or more.
    gl.uniform1f(d.loc.u_jump, 12 * stepMercator);
    // A GL line is one pixel wide. A coloured streak keeps that width, inside a
    // light edge one pixel either side drawn first (four offset passes), so the
    // colour holds against both dark and light cloud.
    const px = [2 / gl.drawingBufferWidth, 2 / gl.drawingBufferHeight];
    let halo = tintFrame || pItem.halo ? [[-1, 0], [1, 0], [0, -1], [0, 1]] : [];
    let body = [[0, 0]];
    if (pItem.flow) {
      // a white streak two device pixels wide (about one CSS pixel at any pixel ratio), a dark edge just outside it
      const sz = this.map.getZoom() < 5 ? 0 : Math.max(1, Math.round(this.map.getPixelRatio()));
      body = []; for (let i = 0; i <= sz; i++) for (let j = 0; j <= sz; j++) body.push([i, j]);
      halo = [[-1, 0], [sz + 1, 0], [0, -1], [0, sz + 1], [-1, sz + 1], [sz + 1, -1]];
    }
    for (const shift of shifts) {
      gl.uniform1f(d.loc.u_worldShift, shift);
      for (const [pass, offsets] of [[1, halo], [0, body]]) {
        gl.uniform1f(d.loc.u_halo, pass);
        for (const [ox, oy] of offsets) {
          gl.uniform2f(d.loc.u_shift, ox * px[0], oy * px[1]);
          gl.drawArrays(gl.LINES, 0, Math.round(this.particleCount * app.quality.spec.particles) * 2);
        }
      }
    }

    if (advance) {
      const swap = this.posA; this.posA = this.posB; this.posB = swap;
      const rs = this.resA; this.resA = this.resB; this.resB = rs;
    }
  }

  // The elevation texture the streaks are bent by (unit 4), or none: u_terr 0 leaves the wind as it is.
  bindFlowDem(loc, dem) {
    const gl = this.gl;
    gl.uniform1i(loc.u_dem, 4);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, dem ? dem.tex : this.app.tcBlank());
    gl.uniform1f(loc.u_terr, dem ? dem.amount : 0);
    if (!dem) return;
    gl.uniform4f(loc.u_demRect, dem.x0, dem.y0, dem.w, dem.h);
    gl.uniform2f(loc.u_demSize, dem.pw, dem.ph);
    gl.uniform1f(loc.u_demPxM, dem.pxM);
  }

  // Hand the context back roughly as MapLibre expects to find it. Leaving the
  // active texture unit at 2 will corrupt the next layer's bindings.
  finish(gl) {
    gl.activeTexture(gl.TEXTURE0);
    this.map.triggerRepaint();
  }
}
