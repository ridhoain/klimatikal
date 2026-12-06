/* Animated flat scenes for the six air mass types (Just for Fun). Each one is built from plain SVG
 * shapes; all movement is CSS in quiz.css (classes fz-*), so it stops under prefers-reduced-motion.
 * window.QUIZ_SCENES[code]() returns an SVG string. Nothing here depends on language or on the
 * scores. Scenes are illustrations of the typical weather of each air mass, not data.
 */
(function () {
  "use strict";
  var W = 800, H = 360;

  // ---- tiny SVG helpers ----
  function A(o) { var s = ""; for (var k in o) { if (o[k] !== undefined) s += " " + k + '="' + o[k] + '"'; } return s; }
  function E(tag, o, inner) { return "<" + tag + A(o) + (inner == null ? "/>" : ">" + inner + "</" + tag + ">"); }
  function G(cls, inner, o) { o = o || {}; o["class"] = cls; return E("g", o, inner); }
  function R(seed) { var s = seed % 2147483647; if (s <= 0) s += 2147483646; return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; }; }
  function n1(v) { return Math.round(v * 10) / 10; }
  function pts(arr) { return arr.map(function (p) { return n1(p[0]) + "," + n1(p[1]); }).join(" "); }
  function poly(arr, fill, o) { o = o || {}; o.points = pts(arr); o.fill = fill; return E("polygon", o); }
  function rect(x, y, w, h, fill, o) { o = o || {}; o.x = x; o.y = y; o.width = w; o.height = h; o.fill = fill; return E("rect", o); }
  function circle(x, y, r, fill, o) { o = o || {}; o.cx = x; o.cy = y; o.r = r; o.fill = fill; return E("circle", o); }
  function bands(cols, y0, y1) {
    var h = (y1 - y0) / cols.length, s = "";
    cols.forEach(function (c, i) { s += rect(0, n1(y0 + i * h), W, n1(h + 1), c); });
    return s;
  }
  // A wave band that repeats every 80px, so translating it by -80px loops without a seam.
  function wave(y, amp, fill, cls) {
    var d = "M-80 " + y, i;
    for (i = 0; i < 12; i++) d += " q20 " + (-amp) + " 40 0 t40 0";
    d += " V" + (H + 10) + " H-80Z";
    return E("path", { d: d, fill: fill, "class": cls || "fz-wave" });
  }
  // Repeat the same content every `period` px, so a translate of one period loops seamlessly.
  function tileX(period, count, fn) { var s = "", k; for (k = 0; k < count; k++) s += E("g", { transform: "translate(" + k * period + " 0)" }, fn()); return s; }
  function tileY(period, count, fn) { var s = "", k; for (k = -1; k < count; k++) s += E("g", { transform: "translate(0 " + k * period + ")" }, fn()); return s; }
  // A wavy line (not a filled band) that repeats every 80px.
  function waveLine(y, amp, stroke, op, cls) {
    var d = "M-80 " + y, i;
    for (i = 0; i < 12; i++) d += " q20 " + (-amp) + " 40 0 t40 0";
    return E("path", { d: d, fill: "none", stroke: stroke, "stroke-width": 2, opacity: op, "class": cls || "fz-wave" });
  }
  // Falling rain: the clip stays still while the streaks inside it move, so the rain never leaves its shaft.
  function rain(id, x, y, w, h, seed, perRow, stroke, sw, op, len) {
    var tile = tileY(40, Math.ceil(h / 40) + 1, function () {
      var q = R(seed), t = "", k, px;
      for (k = 0; k < perRow; k++) { px = x + q() * w; t += E("line", { x1: n1(px), y1: n1(q() * 40), x2: n1(px - 3), y2: n1(q() * 40 + len), stroke: stroke, "stroke-width": sw, opacity: op }); }
      return t;
    });
    return E("clipPath", { id: id }, rect(x, y, w, h, "#000")) + E("g", { "clip-path": "url(#" + id + ")" }, G("fz-rain", tile));
  }
  function star4(x, y, r, fill, cls) {
    var d = "M" + x + " " + (y - r) + " Q" + x + " " + y + " " + (x + r) + " " + y + " Q" + x + " " + y + " " + x + " " + (y + r) + " Q" + x + " " + y + " " + (x - r) + " " + y + " Q" + x + " " + y + " " + x + " " + (y - r) + "Z";
    return E("path", { d: d, fill: fill, "class": cls });
  }
  function cloud(x, y, s, fill, shade) {
    var body = circle(-34, -14, 22, fill) + circle(0, -27, 31, fill) + circle(36, -16, 24, fill) + E("rect", { x: -64, y: -16, width: 132, height: 16, rx: 8, fill: fill });
    if (shade) body += E("rect", { x: -62, y: -7, width: 128, height: 7, rx: 3.5, fill: shade });
    return E("g", { transform: "translate(" + x + " " + y + ") scale(" + s + ")" }, body);
  }
  function spruce(x, yb, h, fill, snow) {
    var w = h * 0.5, s = "", k, ty, by, hw;
    for (k = 0; k < 3; k++) {
      ty = yb - h * (1 - k * 0.27); by = ty + h * 0.44; hw = w * (0.34 + k * 0.17);
      s += poly([[x, ty], [x + hw, by], [x - hw, by]], fill);
    }
    s += rect(x - h * 0.03, yb - h * 0.1, h * 0.06, h * 0.1, fill);
    if (snow) s += poly([[x, yb - h], [x + w * 0.19, yb - h * 0.8], [x - w * 0.19, yb - h * 0.8]], snow);
    return s;
  }
  function palm(x, y, s, trunk, leaf, leaf2) {
    var fr = "", angles = [-172, -142, -108, -72, -38, -8, 160, 24], i;
    for (i = 0; i < angles.length; i++) {
      fr += E("path", { d: "M0 0 C14 -18 38 -18 58 -2 C38 -9 16 -5 0 0Z", fill: i % 2 ? leaf2 : leaf, transform: "rotate(" + angles[i] + ")" });
    }
    return E("g", { transform: "translate(" + x + " " + y + ") scale(" + s + ")" },
      E("path", { d: "M0 0 C4 -40 -2 -80 6 -118", stroke: trunk, "stroke-width": 7, fill: "none", "stroke-linecap": "round" }) +
      G("fz-sway", E("g", { transform: "translate(6 -118)" }, fr)));
  }
  function bird(x, y, s, fill) {
    return E("g", { transform: "translate(" + x + " " + y + ") scale(" + s + ")" },
      E("path", { d: "M-9 0 Q-4.5 -6 0 0 Q4.5 -6 9 0 Q4.5 -3 0 3 Q-4.5 -3 -9 0Z", fill: fill }));
  }
  function sailboat(x, y, s) {
    return E("g", { transform: "translate(" + x + " " + y + ") scale(" + s + ")" }, G("fz-bob",
      E("path", { d: "M-34 0 H34 L26 12 H-26Z", fill: "#F4F1E8" }) + E("path", { d: "M-30 4 H30 L28 7 H-28Z", fill: "#D8553C" }) +
      E("rect", { x: -1.5, y: -58, width: 3, height: 58, fill: "#5B4636" }) +
      poly([[3, -56], [3, -6], [32, -6]], "#FFFFFF") + poly([[-4, -48], [-4, -6], [-26, -6]], "#F1E7D0")));
  }

  var SCENES = {};

  // ---- cA: Continental Arctic. Ice sheet, low sun, blowing snow, glinting ice. ----
  SCENES.cA = function () {
    var r = R(11), s = "", i, x, y, w, h;
    s += bands(["#8FB8D2", "#A9CADC", "#C5DEE8", "#E0EDF1", "#F2EDE2"], 0, 252);
    s += G("fz-pulse", circle(560, 246, 78, "#FFF1C2", { opacity: 0.16 }) + circle(560, 246, 48, "#FFF1C2", { opacity: 0.28 }));
    s += circle(560, 246, 24, "#FFF8DD");
    s += G("fz-drift s", E("ellipse", { cx: 190, cy: 70, rx: 120, ry: 5, fill: "#FFFFFF", opacity: 0.55 }) + E("ellipse", { cx: 250, cy: 88, rx: 80, ry: 4, fill: "#FFFFFF", opacity: 0.45 }));
    s += G("fz-drift", E("ellipse", { cx: 640, cy: 44, rx: 100, ry: 4, fill: "#FFFFFF", opacity: 0.5 }));
    s += poly([[0, 252], [90, 246], [160, 251], [260, 244], [350, 250], [470, 245], [600, 250], [720, 244], [800, 249], [800, 270], [0, 270]], "#B3CEDB");
    s += rect(0, 252, W, 108, "#E6F0F4");
    s += G("fz-twinkle", rect(546, 252, 28, 70, "#FFF8DD", { opacity: 0.35 }));
    for (i = 0; i < 7; i++) {
      y = 268 + i * 13; w = 70 + i * 26; h = 12 + i * 8; x = r() * (W + 120) - 60;
      s += poly([[x, y], [x + w * 0.46, y - h], [x + w * 0.5, y]], "#BFD5E1");
      s += poly([[x + w * 0.46, y - h], [x + w * 0.74, y], [x + w * 0.5, y]], "#C9DCE6");
      s += poly([[x + w * 0.46, y - h], [x + w, y], [x + w * 0.74, y]], "#F8FBFC");
    }
    s += rect(0, 318, W, 42, "#D6E5EC", { opacity: 0.55 });
    s += G("fz-streak", tileX(200, 6, function () {
      var q = R(5), t = "", k;
      for (k = 0; k < 9; k++) t += rect(n1(q() * 190), n1(262 + q() * 78), n1(40 + q() * 80), 2.4, "#FFFFFF", { rx: 1.2, opacity: 0.8 });
      return t;
    }));
    for (i = 0; i < 9; i++) s += star4(n1(40 + r() * 720), n1(268 + r() * 80), 4 + r() * 3, "#FFFFFF", "fz-twinkle d" + (i % 5));
    return s;
  };

  // ---- cP: Continental Polar. Taiga under a clear cold sky; smoke rises straight (stable air). ----
  SCENES.cP = function () {
    var r = R(23), s = "", i, x;
    s += bands(["#7FADD0", "#97BEDA", "#B3D1E3", "#CFE3EE", "#E4EEF3"], 0, 236);
    s += circle(170, 226, 46, "#FFF1C2", { opacity: 0.22 }) + circle(170, 226, 20, "#FFF6D6");
    s += G("fz-drift s", E("ellipse", { cx: 520, cy: 56, rx: 150, ry: 5, fill: "#FFFFFF", opacity: 0.6 }) + E("ellipse", { cx: 600, cy: 76, rx: 90, ry: 4, fill: "#FFFFFF", opacity: 0.5 }));
    s += G("fz-drift", E("ellipse", { cx: 190, cy: 112, rx: 110, ry: 4, fill: "#FFFFFF", opacity: 0.5 }));
    s += poly([[0, 236], [0, 214], [120, 200], [230, 218], [360, 196], [500, 216], [640, 198], [800, 214], [800, 236]], "#DCE8F0");
    for (x = 10; x < W; x += 24) s += spruce(x + r() * 8, 240, 34 + r() * 14, "#3C6A68");
    s += rect(0, 238, W, 122, "#F2F7FA");
    s += poly([[0, 262], [260, 252], [520, 258], [800, 250], [800, 360], [0, 360]], "#E7F0F5");
    for (x = 0; x < W + 40; x += 34) s += spruce(x + r() * 12, 262 + r() * 4, 56 + r() * 20, "#24504E", "#F4F8FA");
    s += poly([[168, 292], [470, 292], [700, 336], [300, 336]], "#C9DCE8", { opacity: 0.55 });
    // cabin
    s += rect(548, 262, 66, 36, "#7A5440") + poly([[538, 262], [581, 236], [624, 262]], "#3D2C25") + poly([[545, 262], [581, 241], [617, 262], [610, 262], [581, 246], [552, 262]], "#F4F8FA");
    s += rect(596, 232, 9, 20, "#5A4034") + rect(564, 272, 14, 14, "#FFD27A") + rect(592, 276, 12, 22, "#4A3429");
    s += G("fz-smoke", circle(600, 226, 7, "#E9EEF2", { opacity: 0.9 }));
    s += G("fz-smoke d1", circle(600, 226, 8, "#E9EEF2", { opacity: 0.9 }));
    s += G("fz-smoke d2", circle(600, 226, 6, "#E9EEF2", { opacity: 0.9 }));
    for (x = -20; x < 140; x += 130) s += spruce(x + 40, 372, 190, "#143B3B", "#F4F8FA");
    s += spruce(748, 372, 214, "#143B3B", "#F4F8FA") + spruce(690, 372, 150, "#1B4745", "#F4F8FA");
    s += G("fz-streak s", tileX(240, 5, function () {
      var q = R(9), t = "", k;
      for (k = 0; k < 7; k++) t += rect(n1(q() * 230), n1(290 + q() * 56), n1(26 + q() * 50), 2, "#FFFFFF", { rx: 1, opacity: 0.7 });
      return t;
    }));
    for (i = 0; i < 12; i++) s += star4(n1(30 + r() * 740), n1(40 + r() * 230), 3 + r() * 3, "#FFFFFF", "fz-twinkle d" + (i % 5));
    return s;
  };

  // ---- mP: Maritime Polar. Grey low cloud, drizzle, a cool sea, a lighthouse. ----
  SCENES.mP = function () {
    var r = R(37), s = "", i, x;
    s += bands(["#566C77", "#68808A", "#7F959C", "#98ABB0"], 0, 216);
    s += G("fz-drift s", poly([[-60, 0], [860, 0], [860, 96], [800, 112], [740, 94], [690, 118], [620, 98], [560, 124], [490, 100], [420, 126], [350, 102], [280, 120], [210, 96], [140, 122], [70, 98], [0, 116], [-60, 100]], "#4D626D", { opacity: 0.95 }));
    s += G("fz-drift f", poly([[-60, 110], [860, 110], [860, 150], [790, 168], [720, 148], [640, 172], [560, 150], [480, 176], [400, 152], [320, 172], [240, 150], [160, 170], [80, 148], [0, 166], [-60, 150]], "#6A828C", { opacity: 0.9 }));
    s += rect(0, 214, W, 3, "#B7C6C8", { opacity: 0.6 });
    s += rect(0, 216, W, 144, "#3F6571");
    s += wave(226, 3, "#487381", "fz-wave s") + wave(250, 5, "#3B6270", "fz-wave") + wave(280, 6, "#305462", "fz-wave f") + wave(318, 8, "#264656", "fz-wave");
    for (i = 0; i < 10; i++) s += E("ellipse", { cx: n1(40 + r() * 720), cy: n1(236 + r() * 100), rx: n1(8 + r() * 8), ry: 2, fill: "#E8F0F0", "class": "fz-twinkle d" + (i % 5), opacity: 0.8 });
    // headland and lighthouse
    s += poly([[0, 150], [60, 168], [120, 190], [180, 214], [230, 262], [260, 360], [0, 360]], "#26363D");
    s += poly([[0, 232], [90, 226], [160, 246], [214, 290], [236, 360], [0, 360]], "#1D2B31");
    s += poly([[88, 176], [112, 176], [118, 130], [82, 130]], "#E9E3D3") + rect(86, 146, 30, 10, "#2F6F73") + rect(84, 164, 34, 8, "#2F6F73");
    s += rect(86, 118, 28, 12, "#F5D77A") + poly([[82, 118], [100, 102], [118, 118]], "#2B3B42") + rect(80, 128, 40, 4, "#2B3B42");
    s += G("fz-beam", poly([[114, 124], [470, 84], [470, 168]], "#FFF0B0"), { opacity: 0.16 });
    s += rain("fz-c-mP", 0, 90, W, 250, 3, 26, "#D4E1E3", 1.3, 0.5, 14);
    s += G("fz-fly", bird(210, 150, 1.2, "#EEF3F2") + bird(238, 162, 0.9, "#EEF3F2"));
    return s;
  };

  // ---- cT: Continental Tropical. Dunes, white-hot sun, heat shimmer, a dust devil. ----
  SCENES.cT = function () {
    var r = R(41), s = "", i;
    s += bands(["#6FB0D7", "#93C5DD", "#C6D9D6", "#EAD9AE", "#F2CF94"], 0, 236);
    s += G("fz-pulse", circle(610, 108, 92, "#FFE29A", { opacity: 0.16 }) + circle(610, 108, 62, "#FFE29A", { opacity: 0.28 }));
    s += circle(610, 108, 36, "#FFFCEB");
    s += G("fz-drift s", E("ellipse", { cx: 190, cy: 62, rx: 130, ry: 5, fill: "#FFFFFF", opacity: 0.5 }) + E("ellipse", { cx: 270, cy: 84, rx: 80, ry: 4, fill: "#FFFFFF", opacity: 0.4 }));
    s += poly([[0, 236], [0, 214], [60, 212], [74, 200], [140, 198], [152, 214], [250, 214], [262, 206], [330, 206], [346, 236]], "#C98C5E", { opacity: 0.8 });
    s += poly([[0, 236], [120, 226], [260, 238], [420, 224], [600, 238], [800, 226], [800, 262], [0, 262]], "#E9B96F");
    s += poly([[0, 262], [150, 238], [330, 262], [330, 300], [0, 300]], "#D7974F") + poly([[150, 238], [330, 262], [250, 262]], "#C58443");
    s += poly([[330, 262], [500, 246], [800, 262], [800, 300], [330, 300]], "#DDA25A") + poly([[500, 246], [800, 262], [640, 262]], "#F0C98A");
    s += poly([[0, 300], [220, 282], [520, 308], [800, 288], [800, 360], [0, 360]], "#C57C3C");
    s += poly([[220, 282], [520, 308], [380, 308]], "#AF6A2F") + poly([[800, 288], [520, 308], [660, 300]], "#E9B66F");
    s += G("fz-shimmer", waveLine(232, 3.5, "#FFF6D6", 0.75, "fz-wave s") + waveLine(241, 3.5, "#FFF6D6", 0.65, "fz-wave") + waveLine(251, 3.5, "#FFF6D6", 0.5, "fz-wave f"));
    // dust devil
    var dd = "", k, yy, ww;
    for (k = 0; k < 7; k++) { yy = -k * 15; ww = 5 + k * 3.4; dd += E("ellipse", { cx: 0, cy: yy, rx: ww, ry: 4.4, fill: "#B9743C", opacity: 0.7 }); }
    s += E("g", { transform: "translate(300 266)" }, G("fz-devil", dd));
    s += G("fz-streak", tileX(200, 6, function () {
      var q = R(7), t = "", j;
      for (j = 0; j < 8; j++) t += rect(n1(q() * 190), n1(292 + q() * 56), n1(30 + q() * 70), 2.2, "#F6DDB0", { rx: 1.1, opacity: 0.75 });
      return t;
    }));
    return s;
  };

  // ---- mT: Maritime Tropical. Warm sea, fair clouds, a sailboat, palms. ----
  SCENES.mT = function () {
    var r = R(53), s = "", i;
    s += bands(["#3F97D0", "#62B0DA", "#8FCBE3", "#BDE0EA", "#DDEEEA"], 0, 204);
    s += G("fz-pulse", circle(650, 92, 80, "#FFF0A8", { opacity: 0.22 })) + circle(650, 92, 34, "#FFF3B8");
    s += G("fz-drift", cloud(160, 96, 1.1, "#FFFFFF", "#C9DBEA") + cloud(300, 150, 0.7, "#FFFFFF", "#C9DBEA"));
    s += G("fz-drift s", cloud(520, 64, 0.8, "#FFFFFF", "#C9DBEA") + cloud(720, 138, 0.9, "#FFFFFF", "#C9DBEA"));
    s += G("fz-drift f", cloud(60, 168, 0.6, "#F4FAFC", "#D2E3EC"));
    s += rect(0, 186, W, 22, "#E6F4EE", { opacity: 0.6 });
    s += rect(0, 204, W, 156, "#1C8FA6");
    s += wave(214, 3, "#2AA3B5", "fz-wave s") + wave(238, 5, "#1B8399", "fz-wave") + wave(272, 6, "#146E85", "fz-wave f") + wave(312, 8, "#0F5A70", "fz-wave");
    for (i = 0; i < 14; i++) s += rect(n1(560 + r() * 180), n1(214 + r() * 60), n1(8 + r() * 14), 2, "#FFF6C8", { rx: 1, "class": "fz-twinkle d" + (i % 5) });
    s += sailboat(470, 238, 1);
    s += poly([[0, 300], [150, 292], [300, 318], [420, 360], [0, 360]], "#F2DBA2") + poly([[0, 322], [180, 314], [330, 340], [380, 360], [0, 360]], "#E6C987");
    s += palm(70, 318, 1, "#6B4B35", "#2F9A5A", "#237A47") + palm(168, 330, 0.8, "#6B4B35", "#38A862", "#2A8650");
    s += G("fz-fly", bird(380, 110, 1.1, "#FFFFFF") + bird(406, 122, 0.8, "#FFFFFF"));
    return s;
  };

  // ---- mE: Maritime Equatorial. A towering thunderstorm, rain shaft, lightning, an island. ----
  SCENES.mE = function () {
    var s = "", i;
    s += bands(["#222F4A", "#33466A", "#506C8C", "#7C97AC", "#B9B7A6"], 0, 206);
    s += E("ellipse", { cx: 70, cy: 198, rx: 150, ry: 34, fill: "#FFB454", opacity: 0.42 });
    // thunderstorm: flat anvil, a column of puffs, a dark flat base with mammatus
    s += E("ellipse", { cx: 470, cy: 62, rx: 330, ry: 13, fill: "#E3EAF1" }) + E("ellipse", { cx: 470, cy: 74, rx: 300, ry: 9, fill: "#B3C2D1" });
    s += poly([[392, 152], [384, 100], [412, 64], [548, 64], [578, 100], [572, 152]], "#B8C6D4");
    s += G("fz-bubble d1", circle(404, 104, 28, "#DCE5EE") + circle(560, 104, 28, "#DCE5EE") + circle(420, 76, 30, "#E9EFF5") + circle(548, 76, 30, "#E9EFF5"));
    s += G("fz-bubble", circle(448, 56, 36, "#F6F9FB") + circle(510, 52, 34, "#F6F9FB") + circle(480, 76, 38, "#F6F9FB"));
    s += G("fz-bubble d2", circle(436, 124, 32, "#C3D0DD") + circle(526, 126, 32, "#C3D0DD") + circle(480, 114, 34, "#D2DCE6"));
    s += poly([[300, 152], [340, 142], [640, 142], [690, 152], [690, 160], [300, 160]], "#4C5C74");
    for (i = 0; i < 10; i++) s += circle(322 + i * 40, 162, 9 + (i % 3) * 2, "#586A82");
    // rain shaft
    s += poly([[330, 164], [650, 164], [704, 216], [276, 216]], "#71859C", { opacity: 0.75 });
    s += rain("fz-c-mE", 276, 164, 430, 52, 19, 30, "#E4ECF3", 1.8, 0.75, 16);
    s += G("fz-flash", poly([[494, 160], [472, 160], [488, 188], [470, 188], [452, 226], [482, 196], [496, 196], [480, 170]], "#FFF6B0") + E("ellipse", { cx: 480, cy: 110, rx: 160, ry: 50, fill: "#FFFFFF", opacity: 0.3 }), { opacity: 0 });
    s += rect(0, 206, W, 154, "#1D5560");
    s += wave(214, 3, "#27707A", "fz-wave s") + wave(240, 5, "#1C5C67", "fz-wave") + wave(274, 6, "#164B58", "fz-wave f") + wave(314, 8, "#103C49", "fz-wave");
    s += rect(330, 216, 330, 6, "#9CB2C0", { opacity: 0.35, "class": "fz-twinkle" });
    // island
    s += poly([[0, 206], [60, 178], [150, 168], [230, 196], [300, 214], [340, 226], [0, 226]], "#2E7A4C") + poly([[0, 214], [90, 192], [190, 200], [260, 218], [0, 226]], "#1F5B38");
    s += palm(60, 214, 0.7, "#2A1E18", "#173F2A", "#103222") + palm(112, 206, 0.9, "#2A1E18", "#173F2A", "#103222") + palm(188, 214, 0.6, "#2A1E18", "#173F2A", "#103222");
    // perahu
    s += E("g", { transform: "translate(560 252)" }, G("fz-bob", E("path", { d: "M-40 0 H40 L30 12 H-30Z", fill: "#2A2420" }) + E("rect", { x: -1.5, y: -52, width: 3, height: 52, fill: "#2A2420" }) + poly([[3, -50], [3, -6], [34, -6]], "#E9D2A0") + poly([[-4, -42], [-4, -6], [-28, -6]], "#D9BE86")));
    return s;
  };

  window.QUIZ_SCENES = {};
  Object.keys(SCENES).forEach(function (code) {
    window.QUIZ_SCENES[code] = function () {
      return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">' + SCENES[code]() + "</svg>";
    };
  });
}());
