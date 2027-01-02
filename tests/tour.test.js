// Run with: node --test tests/tour.test.js
import assert from "node:assert";
import test from "node:test";
import { GUIDES, KEY, STEPS, entryMode, guideText, placeCard, readState, tipDue, writeState } from "../web/map/tour.js";

const fresh = () => readState({ getItem: () => null });
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("a first visit gets the welcome card, a shared link only the dot, a returning visitor nothing", () => {
  assert.equal(entryMode(fresh(), "", ""), "card");
  assert.equal(entryMode(fresh(), "#layer=wind&step=3", ""), "card");
  for (const hash of ["#preset=heat", "#mt=Semeru", "#ha=-7,110", "#ra=-7,110", "#meteo=-7,110"]) assert.equal(entryMode(fresh(), hash, ""), "dot", hash);
  assert.equal(entryMode({ ...fresh(), done: true }, "", ""), "none");
});

test("?tour=1 forces the steps and ?tour=0 suppresses them", () => {
  assert.equal(entryMode({ ...fresh(), done: true }, "", "?tour=1"), "tour");
  assert.equal(entryMode(fresh(), "", "?tour=0"), "none");
});

test("the saved state survives a round trip; blocked, broken or older storage reads as a first visit", () => {
  const store = memory();
  writeState(store, { v: 1, done: true, tipsOff: false, guides: ["heat"] });
  assert.deepEqual(readState(store), { v: 1, done: true, tipsOff: false, guides: ["heat"] });
  store.setItem(KEY, "{not json");
  assert.equal(readState(store).done, false);
  store.setItem(KEY, JSON.stringify({ v: 0, done: true }));
  assert.equal(readState(store).done, false);
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readState(blocked).done, false);
  assert.doesNotThrow(() => writeState(blocked, fresh()));
  assert.equal(readState(null).done, false);
});

test("a preset guide shows once, after the welcome card is answered, and not after Skip", () => {
  const done = { ...fresh(), done: true };
  assert.equal(tipDue(done, "heat"), true);
  assert.equal(tipDue(fresh(), "heat"), false);
  assert.equal(tipDue({ ...done, guides: ["heat"] }, "heat"), false);
  assert.equal(tipDue({ ...done, tipsOff: true }, "heat"), false);
  assert.equal(tipDue(done, "heatlegacy"), false);
});

test("a guide drops the sentence about a missing switch, and says tap on a touch screen", () => {
  assert.match(guideText("heat", "intro", "en"), /add UV/);
  assert.doesNotMatch(guideText("heat", "intro", "en", () => false), /UV/);
  assert.equal(guideText("heat", "click", "en", () => true, true), "Tap a heat area to open its panel.");
  assert.match(guideText("heat", "click", "id", () => true, true), /^Ketuk area panas/);
  assert.match(guideText("heat", "far", "en"), /Show me/);
});

test("every step and tip has both languages", () => {
  assert.equal(STEPS.length, 6);
  for (const s of STEPS) {
    assert.equal(s.en.length, s.id.length);
    assert.ok([...s.en, ...s.id].every((t) => t.length > 3));
  }
  for (const guide of Object.values(GUIDES)) {
    for (const part of ["intro", "click", "none", "panel"]) assert.ok([guide[part]].flat().every((s) => s.en && s.id), part);
  }
});

test("the card takes a spot that does not cover the outlined control", () => {
  const view = { width: 1280, height: 800 }, card = { width: 340, height: 220 };
  for (const r of [
    { left: 12, top: 340, right: 212, bottom: 720 }, { left: 240, top: 740, right: 900, bottom: 786 },
    { left: 900, top: 740, right: 1268, bottom: 786 }, { left: 1238, top: 12, right: 1268, bottom: 105 },
  ]) {
    const at = placeCard(card, [r], view, false);
    assert.ok(at.left >= 0 && at.top >= 0 && at.left + card.width <= view.width && at.top + card.height <= view.height);
    assert.ok(at.left >= r.right || at.left + card.width <= r.left || at.top >= r.bottom || at.top + card.height <= r.top, JSON.stringify([r, at]));
  }
});

test("on a phone the card is a bottom sheet, or a top sheet when the control is low", () => {
  const view = { width: 375, height: 812 }, card = { width: 359, height: 220 };
  assert.equal(placeCard(card, [{ left: 12, top: 12, right: 300, bottom: 60 }], view, true).top, 812 - 220 - 8);
  assert.equal(placeCard(card, [{ left: 12, top: 650, right: 363, bottom: 790 }], view, true).top, 8);
});
