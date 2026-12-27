// A once-per-month check: if the app is opened for the first time in a new
// calendar month, show a recap of how far up last month's mountain the
// user got before the mountain visually resets to 0% for the new month.
// This is a one-way ratchet (same pattern as achievements.js's unlock
// tracking) driven by meta.lastSeenMonth, so it fires exactly once per
// month transition, not on every render.

import { loadState, saveState } from "../state/storage.js";
import { getHabits } from "../state/habits.js";
import { getEntriesByHabit } from "../state/derive.js";
import { computeMonthStats, stageForProgress } from "../logic/progress.js";
import { archiveEndedMonthChallenges } from "../logic/challenges.js";
import { todayParts, prevMonth, monthKey, monthLabel } from "../logic/dateUtils.js";
import { openModal } from "./modal.js";

export function maybeShowMonthRecap() {
  const state = loadState();
  const today = todayParts();
  const currentKey = monthKey(today.year, today.month);
  const lastSeenKey = state.meta.lastSeenMonth;

  if (lastSeenKey && lastSeenKey !== currentKey) {
    const ended = prevMonth(today);
    if (!recapEndedMonth(ended, state.meta.firstAscentStart)) return;
  }

  if (lastSeenKey !== currentKey) {
    const latest = loadState();
    latest.meta.lastSeenMonth = currentKey;
    saveState(latest);
  }
}

function recapEndedMonth({ year, month }, firstAscentStart) {
  const habits = getHabits({ includeDeleted: true, includeCompleted: true });
  if (habits.length === 0) return true;
  const stats = computeMonthStats(year, month, habits, getEntriesByHabit(habits), firstAscentStart);
  if (stats.ascentDaysCount === 0) return true;
  if (!archiveEndedMonthChallenges(stats, monthKey(year, month))) return false;
  showRecap(year, month, stats.progress);
  return true;
}

function showRecap(year, month, progress) {
  const pct = Math.round(progress * 100);
  const stage = stageForProgress(progress);
  const reachedSummit = progress >= 1;

  const resultLine = reachedSummit
    ? "🚩 Вершина покорена! Отличная стабильность весь месяц."
    : `Вы поднялись до этапа «${stage.label}». В этот раз до вершины не хватило — но гора уже ждёт нового восхождения.`;

  openModal({
    title: `Итоги месяца: ${monthLabel(year, month)}`,
    bodyHtml: `
      <p class="month-recap-pct">${pct}%</p>
      <p class="modal-message">${resultLine}</p>
      <p class="modal-message">Новый месяц — новая гора: прогресс обнулился, восхождение начинается заново.</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-primary btn-block" id="recap-ok">Начать новый месяц</button>
      </div>
    `,
    onMount: (sheet, close) => {
      sheet.querySelector("#recap-ok").addEventListener("click", close);
    },
  });
}
