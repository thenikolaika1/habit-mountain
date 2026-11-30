import assert from "node:assert/strict";
import { test } from "node:test";
import { computeMonthStats } from "../js/logic/progress.js";
import { addHabit, deleteHabitPermanently } from "../js/state/habits.js";
import { loadState, migrate, saveState } from "../js/state/storage.js";
import { todayKey } from "../js/logic/dateUtils.js";

test("the first ascent counts only days from creation through month end", () => {
  const start = "2026-11-18";
  const habits = [{ id: "read", createdAt: start + "T12:00:00", type: "boolean" }];
  const entries = { read: { "2026-11-17": true } };
  const month = (m, date) => computeMonthStats(2026, m, habits, entries, date);
  assert.equal(month(10, start).remainingDays, 13);
  for (let day = 18; day <= 30; day++) {
    entries.read["2026-11-" + day] = true;
    const stats = month(10, start);
    assert.equal(stats.progress, (day - 17) / 13);
    assert.equal(stats.remainingDays, 30 - day);
  }
  assert.equal(month(11, start).remainingDays, 31);
  assert.equal(month(11, start).shortened, false);
  assert.equal(month(10, "2026-11-01").shortened, false);
  assert.equal(month(10, false).progress, 14 / 30);
});

test("old saves retain their scale and new starts survive deletion and reload", () => {
  globalThis.localStorage = { setItem() {} };
  const entries = { old: { "2026-11-18": true } };
  const legacy = migrate({ habits: [{ id: "old", archived: true }], entries });
  assert.equal(legacy.meta.firstAscentStart, false);
  assert.deepEqual(legacy.entries, entries);
  saveState(legacy);
  addHabit({ name: "Read", type: "boolean" });
  assert.equal(loadState().meta.firstAscentStart, false);
  saveState(migrate(null));
  const first = addHabit({ name: "Read", type: "boolean" });
  assert.equal(loadState().meta.firstAscentStart, todayKey());
  deleteHabitPermanently(first.id);
  const restored = migrate(JSON.parse(JSON.stringify(loadState())));
  assert.equal(restored.meta.firstAscentStart, todayKey());
});
