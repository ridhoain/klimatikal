// Run with: node --test tests/legend.test.js
// legendTickPos lives in web/map.js (a browser script, not a module), so the test reads that one function out of
// the file and evaluates it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.join(__dirname, "../web/map.js"), "utf8");
const m = /^function legendTickPos[\s\S]*?^}/m.exec(src);
assert.ok(m, "legendTickPos not found in web/map.js");
const legendTickPos = new Function(`${m[0]}; return legendTickPos;`)();

// The temperature stops, as in RAMPS.temp: 14 stops, so the bar has 13 equal gaps.
const stops = [-40, -25, -10, 0, 10, 18, 22, 25, 28, 31, 34, 37, 40, 45].map((v) => [v]);
const gap = (k) => k / 13;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("a value on a stop sits at that stop's place", () => {
  close(legendTickPos(stops, -40), 0);
  close(legendTickPos(stops, 0), gap(3));
  close(legendTickPos(stops, 10), gap(4));
  close(legendTickPos(stops, 25), gap(7));
  close(legendTickPos(stops, 40), gap(12));
  close(legendTickPos(stops, 45), 1);
});

test("a value between two stops is placed by how far it is between them", () => {
  close(legendTickPos(stops, 20), gap(5.5));            // halfway from 18 to 22
  close(legendTickPos(stops, 30), gap(8 + 2 / 3));      // two thirds of the way from 28 to 31
  close(legendTickPos(stops, 35), gap(10 + 1 / 3));     // a third of the way from 34 to 37
});

test("a value beyond either end is held at the end", () => {
  close(legendTickPos(stops, -60), 0);
  close(legendTickPos(stops, 60), 1);
});

test("places rise with the value, so labels never swap order", () => {
  const ticks = [-40, 0, 10, 20, 25, 30, 35, 40];
  const p = ticks.map((v) => legendTickPos(stops, v));
  for (let i = 1; i < p.length; i++) assert.ok(p[i] > p[i - 1]);
});
