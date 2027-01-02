// Run with: node --test tests/rain-panel.test.js
import assert from "node:assert";
import test from "node:test";
import { ensChart, ensWindow, rainAround, rainCircle, rainColour, runTime, scalePos, windowSum } from "../web/map/rain-panel.js";

test("the ensemble window holding a time, by clock time from the ensemble's own run", () => {
  const ends = [24, 48, 72], run = "2027-01-01T12Z", at = (h) => runTime(run) + h * 3600e3;
  assert.strictEqual(runTime(run), Date.UTC(2027, 0, 1, 12));
  assert.strictEqual(ensWindow(ends, 24, run, at(0)), -1);
  assert.strictEqual(ensWindow(ends, 24, run, at(3)), 0);
  assert.strictEqual(ensWindow(ends, 24, run, at(24)), 0);
  assert.strictEqual(ensWindow(ends, 24, run, at(27)), 1);
  assert.strictEqual(ensWindow(ends, 24, run, at(75)), -1);
});

test("the intensity scale places a rate between the key's evenly spaced classes", () => {
  assert.strictEqual(scalePos(0), 0);
  assert.strictEqual(scalePos(2.5), 0.5);
  assert.strictEqual(scalePos(3.75), 3.5 / 6);
  assert.strictEqual(scalePos(50), 1);
  assert.match(rainColour(0), /^#|^rgb/);
  assert.match(rainColour(100), /^rgb/);
});

test("the map forecast is summed only over a fully covered window", () => {
  const H = 3600e3, times = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27].map((h) => h * H), per3h = times.map(() => 1);
  assert.strictEqual(windowSum(times, per3h, 24 * H, 24), 8);
  assert.strictEqual(windowSum(times, per3h, 48 * H, 24), null);
});

test("the ensemble chart draws quartile boxes only when the run carries them", () => {
  const opts = { num: (v, d = 0) => v.toFixed(d), tt: (en) => en, esc: (v) => v };
  const w = { day: "Sat 2", time: "19:00", q10: 2, q50: 9, q90: 21, p10: 48, own: null };
  assert.doesNotMatch(ensChart([w], opts), /class="wh"|class="b2"/);
  assert.match(ensChart([{ ...w, q0: 0, q25: 5, q75: 14, q100: 40 }], opts), /class="wh"[\s\S]*class="b2"/);
});

test("a place's circle: size is the share of its surroundings that get rain, colour the intensity", () => {
  assert.strictEqual(rainCircle(1, 2).size, 54);
  assert.strictEqual(rainCircle(0.25, 2).size, 27);
  assert.strictEqual(rainCircle(0, 0).size, 12);
  assert.notStrictEqual(rainCircle(0.5, 1).fill, rainCircle(0.5, 8).fill);
});

test("the surroundings of a place: share of cells raining and the mean rate over them", () => {
  const W = 1440, H = 721, A = new Float32Array(W * H);
  const at = (lat, lng) => (90 - lat) * 4 * W + (lng + 180) * 4;
  assert.deepStrictEqual(rainAround(A, W, H, -2, 112), { share: 0, rate: 0 });
  A[at(-2, 112)] = 6;                                   // 2 mm/h in one cell of the nine within 50 km
  const r = rainAround(A, W, H, -2, 112);
  assert.ok(r.share > 0 && r.share < 0.2);
  assert.strictEqual(r.rate, 2);
});
