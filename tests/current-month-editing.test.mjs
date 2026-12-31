import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMonthGrid, isDateEditable } from "../js/logic/dateUtils.js";
import { getEntry, setEntry } from "../js/state/entries.js";

test("all past days in the current and previous month are editable, but older months and future days are locked", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 10, 12) });

  assert.equal(isDateEditable("2026-12-01"), true);
  assert.equal(isDateEditable("2026-12-09"), true);
  assert.equal(isDateEditable("2026-12-10"), true);
  assert.equal(isDateEditable("2026-12-11"), false);
  assert.equal(isDateEditable("2026-11-01"), true);
  assert.equal(isDateEditable("2026-11-30"), true);
  assert.equal(isDateEditable("2026-10-31"), false);
  assert.equal(isDateEditable("2027-01-01"), false);
});

test("calendar cells reflect the two-month editing boundary", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 10, 12) });

  const currentMonth = buildMonthGrid(2026, 11).filter(Boolean);
  const previousMonth = buildMonthGrid(2026, 10).filter(Boolean);
  const byDate = (cells, key) => cells.find((cell) => cell.dateKey === key);

  assert.equal(byDate(currentMonth, "2026-12-01").isTooOld, false);
  assert.equal(byDate(currentMonth, "2026-12-09").isTooOld, false);
  assert.equal(byDate(currentMonth, "2026-12-10").isTooOld, false);
  assert.equal(byDate(currentMonth, "2026-12-11").isFuture, true);
  assert.equal(previousMonth.every((cell) => !cell.isTooOld), true);
  assert.equal(buildMonthGrid(2026, 9).filter(Boolean).every((cell) => cell.isTooOld), true);
});

test("setEntry accepts current and previous month backfills and rejects older or future dates", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 10, 12) });
  let saved = null;
  globalThis.localStorage = {
    getItem: () => saved,
    setItem: (_key, value) => { saved = value; },
  };

  setEntry("habit", "2026-12-01", true);
  assert.equal(getEntry("habit", "2026-12-01"), true);

  setEntry("habit", "2026-11-30", true);
  setEntry("habit", "2026-10-31", true);
  setEntry("habit", "2026-12-11", true);
  assert.equal(getEntry("habit", "2026-11-30"), true);
  assert.equal(getEntry("habit", "2026-10-31"), undefined);
  assert.equal(getEntry("habit", "2026-12-11"), undefined);
  assert.equal(getEntry("habit", "2026-12-01"), true);
});


test("January allows December of the previous year, not November", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 1, 12) });
  assert.equal(isDateEditable("2026-12-01"), true);
  assert.equal(isDateEditable("2026-12-31"), true);
  assert.equal(isDateEditable("2026-11-30"), false);
  assert.equal(isDateEditable("2027-01-01"), true);
  assert.equal(isDateEditable("2027-01-02"), false);
  assert.equal(buildMonthGrid(2026, 11).filter(Boolean).every(cell => !cell.isTooOld), true);
  assert.equal(setEntry("habit", "2026-12-31", true), true);
  assert.equal(getEntry("habit", "2026-12-31"), true);
  assert.equal(setEntry("habit", "2026-12-31", false), true);
  assert.equal(getEntry("habit", "2026-12-31"), undefined);
});
