// WebGL helpers shared by the layers: the GLSL decode, ramp textures, data textures, and decodeOnCPU,
// the CPU twin of the GLSL decode. Both must match pipeline/encoding.py (README: the one rule).
// Moved out of web/map.js unchanged (27 December 2026); map.js imports it.

// ---------------------------------------------------------------------------
// Shared GLSL: decode a value from the PNG, and convert mercator to latitude.
// The decode here must match pipeline/encoding.py exactly. If you change one,
// change the other and rerun test_encoding.py.
// ---------------------------------------------------------------------------
export const GLSL_DECODE = `
  uniform int   u_encoding;
  uniform float u_min, u_max, u_gamma;

  float applyRange(float unit) {
    float g = pow(clamp(unit, 0.0, 1.0), u_gamma);
    return g * (u_max - u_min) + u_min;
  }
  // Returns the layer's scalar value: magnitude for a vector layer.
  float decodeValue(vec4 px) {
    if (u_encoding == 1) return applyRange((px.r * 255.0 * 256.0 + px.g * 255.0) / 65535.0);
    if (u_encoding == 2) {
      float u = applyRange(px.r);
      float v = applyRange(px.g);
      return length(vec2(u, v));
    }
    return applyRange(px.r);
  }
  vec2 decodeVector(vec4 px) { return vec2(applyRange(px.r), applyRange(px.g)); }

  const float PI = 3.1415926535897932;
  // mercator y in 0..1 (0 = north edge) -> latitude in degrees
  float mercToLat(float y) { return degrees(2.0 * atan(exp((1.0 - 2.0 * y) * PI)) - PI * 0.5); }
  float latToMerc(float lat) {
    float s = sin(radians(clamp(lat, -85.051129, 85.051129)));
    return 0.5 - log((1.0 + s) / (1.0 - s)) / (4.0 * PI);
  }
  // Data row 0 is 90N and column 0 is 180W, so this is the sampling coordinate.
  vec2 dataUV(float mercX, float mercY) {
    return vec2(fract(mercX), (90.0 - mercToLat(mercY)) / 180.0);
  }`;

export function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}
// Building starts here and is checked at first use: asking for the status makes the browser wait for the
// graphics driver, so programs started together would otherwise be built one after the other.
export function program(gl, vs, fs) {
  const p = gl.createProgram();
  const parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => ({ src, sh: compile(gl, type, src) }));
  for (const { sh } of parts) gl.attachShader(p, sh);
  gl.linkProgram(p);
  let checked = false;
  const check = () => {
    checked = true;
    if (gl.getProgramParameter(p, gl.LINK_STATUS) || gl.isContextLost()) return;
    const bad = parts.find(({ sh }) => !gl.getShaderParameter(sh, gl.COMPILE_STATUS));
    throw new Error(bad ? gl.getShaderInfoLog(bad.sh) + "\n---\n" + bad.src : gl.getProgramInfoLog(p));
  };
  // Look up by naming convention, not by trial: an unused uniform (u_encoding
  // is optimised out of the update shader, which only needs the vector path)
  // has no location, and falling back to getAttribLocation would hand back -1
  // and make gl.uniform1i throw. null is a legal no-op for uniform calls.
  const cache = new Map();
  const loc = new Proxy({}, { get: (_, name) => {
    if (!checked) check();
    if (!cache.has(name)) {
      cache.set(name, String(name).startsWith("a_")
        ? gl.getAttribLocation(p, name)
        : gl.getUniformLocation(p, name));
    }
    return cache.get(name);
  }});
  return { p, loc };
}
export function texture(gl, source, wrapS, channels) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS || gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  // Never let the browser premultiply: the pixels are numbers, not colour.
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  // REPEAT on a 1440x721 texture is only legal in WebGL2. Under WebGL1 a
  // non-power-of-two texture with REPEAT renders black, so fall back and
  // accept a one-texel seam at the antimeridian.
  if (wrapS === gl.REPEAT && !(typeof WebGL2RenderingContext !== "undefined"
        && gl instanceof WebGL2RenderingContext)) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  }
  if (source instanceof Uint8Array) {
    // square data texture for particle state
    const side = Math.sqrt(source.length / 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
  } else if (channels && typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext) {
    // Data frames: the shaders read only .r (and .g), so keep just those channels on the GPU,
    // a quarter (one channel) or half (two) of the memory of RGBA.
    if (channels === 1) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, source);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }
  return t;
}
export function rampBytes(stops, display) {
  const N = 256, data = new Uint8Array(N * 4);
  const [lo, hi] = display;
  for (let i = 0; i < N; i++) {
    const v = lo + (hi - lo) * (i / (N - 1));
    let a = stops[0], b = stops[stops.length - 1];
    for (let s = 0; s < stops.length - 1; s++) {
      if (v >= stops[s][0] && v <= stops[s + 1][0]) { a = stops[s]; b = stops[s + 1]; break; }
    }
    const t = b[0] === a[0] ? 0 : (v - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(a[1][c] + (b[1][c] - a[1][c]) * t);
  }
  return data;
}
// One 256-wide texture with a row per ramp (the shader reads row k at v = (k + 0.5) / rows).
export function rampTexture(gl, stops, display, rows) {
  const lists = rows || [stops];
  const data = new Uint8Array(256 * 4 * lists.length);
  lists.forEach((st, k) => data.set(rampBytes(st, display), k * 256 * 4));
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, lists.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

// Mirrors decodeValue() in GLSL and decode() in encoding.py.
export function decodeOnCPU(spec, px) {
  const range = (unit) => Math.pow(Math.min(1, Math.max(0, unit)), spec.gamma || 1) * (spec.max - spec.min) + spec.min;
  if (spec.encoding === "scalar16") return range((px[0] * 256 + px[1]) / 65535);
  if (spec.encoding === "vector8") return Math.hypot(range(px[0] / 255), range(px[1] / 255));
  return range(px[0] / 255);
}
