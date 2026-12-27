import { escapeHtml } from "../logic/text.js";
import { getHabit } from "../state/habits.js";
import { getEntriesForHabit } from "../state/entries.js";
import { computeCurrentStreak } from "../logic/streaks.js";
import { isDayComplete, getNumericTotal } from "../logic/completion.js";
import { buildMonthGrid, monthLabel, prevMonth, nextMonth, todayParts, completedOn, habitBreakFilter, earliestRelevantDateKey } from "../logic/dateUtils.js";
import { renderMonthSummary } from "../components/monthSummary.js";
import { openDayDetail } from "./dayDetailView.js";
import { heroIllustrationForHabit, wirePhotoFallback, statusRing } from "../illustrations.js";

const WEEKDAY_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"]; // JS Date#getDay(): 0 = Sunday

// Remembers which month is being viewed per habit for the lifetime of the
// page (not persisted) so switching tabs and coming back keeps your place.
const viewMonthByHabit = new Map();

export function renderCalendarView(container, { habitId }) {
  const habit = getHabit(habitId);
  if (!habit) {
    location.hash = "#/habits";
    return;
  }

  const entries = getEntriesForHabit(habitId);
  const streak = computeCurrentStreak(habit, entries);
  const completed = Boolean(completedOn(habit));
  const isOnBreak = habitBreakFilter(habit);
  const firstDate = earliestRelevantDateKey(habit, entries);

  if (!viewMonthByHabit.has(habitId)) {
    const t = todayParts();
    viewMonthByHabit.set(habitId, { year: t.year, month: t.month });
  }
  const current = viewMonthByHabit.get(habitId);
  const today = todayParts();
  const atCurrent = current.year === today.year && current.month === today.month;

  // A fresh navigation into this habit's screen (from the habits list, or
  // from a different habit's screen) vs. an in-place re-render of the
  // screen already showing (subscribe(render) firing from an unrelated
  // state change anywhere in the app, or a cal-prev/cal-next month-nav
  // click) — only the former should jump the scroll position to today
  // below. Checked BEFORE container.innerHTML is overwritten, while the
  // previous screen's content (or nothing, on first load) is still there.
  const existingList = container.querySelector(".day-pill-list");
  const isFreshMount = !existingList || existingList.dataset.habitId !== habitId;

  // buildMonthGrid pads to full weeks with null filler cells (for the
  // 7-column calendar grid used elsewhere) — this screen is a plain
  // vertical list of real days, so the filler cells are simply dropped.
  const days = buildMonthGrid(current.year, current.month).filter(Boolean);
  const meta =
    habit.type === "numeric" ? `Числовая${habit.unit ? " · " + escapeHtml(habit.unit) : ""}` : "Простая · галочка";

  container.innerHTML = `
    <section class="view view--habit-detail">
      <div class="habit-hero">
        ${heroIllustrationForHabit(habit)}
        <button type="button" class="habit-hero-back" id="calendar-back" aria-label="К привычкам">‹</button>
        <div class="habit-hero-scrim">
          <h1 class="habit-hero-title">${escapeHtml(habit.name)}</h1>
          <div class="habit-hero-badges">
            <span class="habit-hero-badge">${meta}</span>
            ${streak > 0 ? `<span class="habit-hero-badge">🔥 ${streak} дн. подряд</span>` : ""}
            ${completed && !habit.deletedAt ? `<span class="habit-hero-badge">Завершена</span>` : ""}
            ${habit.deletedAt ? `<span class="habit-hero-badge">Удалена — доступна только для просмотра</span>` : ""}
          </div>
        </div>
      </div>

      ${
        habit.description
          ? `<div class="habit-note card"><p class="habit-note-text">${escapeHtml(habit.description)}</p></div>`
          : ""
      }

      <div class="calendar-header">
        <button type="button" class="calendar-nav-btn" id="cal-prev" aria-label="Предыдущий месяц">‹</button>
        <h2 class="calendar-title" tabindex="-1" aria-live="polite" aria-atomic="true">${monthLabel(current.year, current.month)}</h2>
        <button type="button" class="calendar-nav-btn" id="cal-next" aria-label="Следующий месяц">›</button>
      </div>
      ${atCurrent ? "" : `<button type="button" class="btn calendar-current-month-btn" id="cal-current">Текущий месяц</button>`}

      <div class="day-pill-list" id="day-pill-list" data-habit-id="${escapeHtml(habitId)}">
        ${days.map((cell) => {
          const locked = cell.isFuture || cell.isTooOld || cell.dateKey < firstDate ||
            habit.deletedAt || completed || isOnBreak(cell.dateKey);
          return dayPillHtml(habit, entries, cell, locked);
        }).join("")}
      </div>
      <p class="calendar-swipe-hint">Свайп или стрелки — соседний месяц</p>

      ${renderMonthSummary(habit, entries, current.year, current.month)}
    </section>
  `;

  wireEvents(container, habit, entries, habitId);
  wirePhotoFallback(container);

  // Jump straight to today's pill on first open, rather than leaving the
  // user looking at the 1st of the month — only when today actually falls
  // within the month currently shown (always true on first open, since
  // viewMonthByHabit seeds with today's month above; not necessarily true
  // if the user had already paged to a different month before navigating
  // away and back, in which case there's simply no today pill to jump to).
  if (isFreshMount) {
    const todayPill = container.querySelector(".day-pill.is-today");
    if (todayPill) todayPill.scrollIntoView({ block: "center" });
  }
}

function dayPillHtml(habit, entries, cell, locked) {
  const value = entries[cell.dateKey];
  const done = isDayComplete(habit, value);
  const classes = ["day-pill"];
  if (cell.isToday) classes.push("is-today");
  if (locked) classes.push("is-locked");
  if (done) classes.push("is-done");

  // Built from the y/m/d numbers, not new Date(cell.dateKey) — parsing an
  // "YYYY-MM-DD" string is UTC per spec and can roll the weekday over in
  // negative-UTC-offset timezones (see dateUtils.js's own note on this).
  const [dy, dm, dd] = cell.dateKey.split("-").map(Number);
  const weekday = WEEKDAY_SHORT[new Date(dy, dm - 1, dd).getDay()];
  const numericTotal = habit.type === "numeric" ? getNumericTotal(value) : 0;
  const valueLabel = numericTotal > 0 ? `${numericTotal}${habit.unit ? ` ${escapeHtml(habit.unit)}` : ""}` : "";

  // `locked` only means "not editable right now" (outside the current
  // month, in the future, or before the habit existed) — it must not hide
  // whether the day was actually completed. Checking `done` first keeps
  // older completed history visible even though previous months are read-only.
  const ringState = done ? "done" : locked ? "locked" : "empty";
  // A completed day that isn't "today" gets the paler/muted checkmark —
  // visually distinct from today's vivid green, whether or not it's still
  // editable (viewing status and being able to edit are separate things).
  const ringMuted = done && !cell.isToday;
  const dateLabel = new Intl.DateTimeFormat("ru-RU", { dateStyle: "full" }).format(new Date(dy, dm - 1, dd));
  const statusLabel = (done ? "Выполнено" : "Не выполнено") + (valueLabel ? ", " + numericTotal + (habit.unit ? " " + habit.unit : "") : "");
  const lockedLabel = cell.isFuture ? ". Будущая дата — недоступна для изменения" : locked ? ". Только просмотр" : "";

  return `
    <button type="button" class="${classes.join(" ")}" data-date-key="${cell.dateKey}" aria-label="${escapeHtml(dateLabel + ". " + statusLabel + lockedLabel)}"${cell.isToday ? ' aria-current="date"' : ""} ${locked ? 'disabled aria-disabled="true"' : 'aria-haspopup="dialog"'}>
      <span class="day-pill-date">
        <span class="day-pill-daynum">${cell.day}</span>
        <span class="day-pill-weekday">${weekday}</span>
      </span>
      <span class="day-pill-body">${valueLabel}</span>
      <span class="day-pill-status" aria-hidden="true">${statusRing({ state: ringState, size: 36, muted: ringMuted })}</span>
    </button>`;
}

function wireEvents(container, habit, entries, habitId) {
  container.querySelector("#calendar-back").addEventListener("click", () => {
    location.hash = "#/habits";
  });

  const goToMonth = (mutator, focusId) => {
    const current = viewMonthByHabit.get(habitId);
    viewMonthByHabit.set(habitId, mutator(current));
    renderCalendarView(container, { habitId });
    // Re-rendering replaces the triggering arrow; keep the keyboard on it.
    if (focusId) container.querySelector("#" + focusId)?.focus({ preventScroll: true });
  };

  container.querySelector("#cal-prev").addEventListener("click", () => goToMonth(prevMonth, "cal-prev"));
  container.querySelector("#cal-next").addEventListener("click", () => goToMonth(nextMonth, "cal-next"));
  container.querySelector("#cal-current")?.addEventListener("click", () => {
    const today = todayParts();
    viewMonthByHabit.set(habitId, { year: today.year, month: today.month });
    renderCalendarView(container, { habitId });
    const todayPill = container.querySelector(".day-pill.is-today:not(:disabled)");
    const target = todayPill || container.querySelector(".calendar-title");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", behavior: "instant" });
  });

  container.querySelectorAll(".day-pill:not([disabled])").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dateKey = btn.dataset.dateKey;
      openDayDetail(habit, dateKey, entries[dateKey]);
    });
  });

  wireSwipe(container.querySelector("#day-pill-list"), {
    onSwipeLeft: () => goToMonth(nextMonth),
    onSwipeRight: () => goToMonth(prevMonth),
  });
}

function wireSwipe(el, { onSwipeLeft, onSwipeRight }) {
  if (!el) return;
  let startX = 0;
  let startY = 0;
  let startTime = 0;

  el.addEventListener(
    "touchstart",
    (e) => {
      const t = e.changedTouches[0];
      startX = t.clientX;
      startY = t.clientY;
      startTime = Date.now();
    },
    { passive: true }
  );

  el.addEventListener(
    "touchend",
    (e) => {
      const t = e.changedTouches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const elapsed = Date.now() - startTime;
      const isSwipe = Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && elapsed < 600;
      if (!isSwipe) return;
      if (dx < 0) onSwipeLeft();
      else onSwipeRight();
    },
    { passive: true }
  );
}
