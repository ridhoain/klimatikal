// Run with: node --test "tests/*.test.js"
import assert from "node:assert/strict";
import { test } from "node:test";
import { due, JOBS, slotTime } from "../ops/dispatcher/worker.js";

const at = (iso) => Date.parse(iso);
const files = (t) => due(t).map((j) => j.file).sort();

test("every job has exactly one of every or at, and every time is on a 15-minute slot", () => {
  for (const j of JOBS) {
    assert.ok(Boolean(j.every) !== Boolean(j.at), j.file);
    for (const t of j.at || []) {
      assert.match(t, /^([01]\d|2[0-3]):(00|15|30|45)$/, `${j.file} ${t}`);
    }
  }
});

test("slotTime rounds down to the slot, so a cron that fires a few seconds late still matches", () => {
  assert.equal(slotTime(at("2026-12-27T07:45:00Z")), "07:45");
  assert.equal(slotTime(at("2026-12-27T07:45:59Z")), "07:45");
  assert.equal(slotTime(at("2026-12-27T07:59:59Z")), "07:45");
  assert.equal(slotTime(at("2026-12-27T00:00:00Z")), "00:00");
});

test("the frequent jobs keep their rhythm", () => {
  assert.deepEqual(files(at("2026-12-27T03:15:00Z")), ["aurora.yml", "satellite-global.yml", "uptime.yml"]);
  assert.deepEqual(files(at("2026-12-27T03:30:00Z")), ["aurora.yml", "satellite-global.yml", "tropical.yml", "uptime.yml"]);
});

test("the forecast jobs are dispatched at their own times", () => {
  assert.ok(files(at("2026-12-27T07:45:00Z")).includes("pipeline.yml"));
  assert.ok(files(at("2026-12-27T19:45:00Z")).includes("pipeline.yml"));
  assert.deepEqual(
    files(at("2026-12-27T08:15:00Z")).filter((f) => ["aifs.yml", "ens.yml"].includes(f)),
    ["aifs.yml", "ens.yml"],
  );
  assert.ok(files(at("2026-12-27T08:30:00Z")).includes("olr.yml"));
  assert.ok(files(at("2026-12-27T22:45:00Z")).includes("so2.yml"));
  assert.ok(!files(at("2026-12-27T08:00:00Z")).includes("pipeline.yml"));
});

test("each scheduled job is dispatched the expected number of times a day", () => {
  const counts = {};
  for (let i = 0; i < 96; i++) {
    for (const f of files(at("2026-12-27T00:00:00Z") + i * 15 * 60 * 1000)) counts[f] = (counts[f] || 0) + 1;
  }
  assert.deepEqual(
    { pipeline: counts["pipeline.yml"], aifs: counts["aifs.yml"], ens: counts["ens.yml"], olr: counts["olr.yml"], fire: counts["fire.yml"], so2: counts["so2.yml"], ibtracs: counts["ibtracs.yml"], tropical: counts["tropical.yml"], uptime: counts["uptime.yml"] },
    { pipeline: 4, aifs: 4, ens: 2, olr: 1, fire: 2, so2: 2, ibtracs: 1, tropical: 48, uptime: 96 },
  );
});
