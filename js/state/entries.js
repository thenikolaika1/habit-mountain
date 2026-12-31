import { loadState, saveState } from "./storage.js";
import { completedOn, habitBreakFilter, isDateEditable } from "../logic/dateUtils.js";

/** Returns the raw stored value for a habit/date, or undefined if not logged. */
export function getEntry(habitId, dateKey) {
  const state = loadState();
  const bucket = state.entries[habitId];
  return bucket ? bucket[dateKey] : undefined;
}

export function getEntriesForHabit(habitId) {
  const state = loadState();
  return state.entries[habitId] || {};
}

/**
 * Sets the value for a habit on a given date. Any day in the previous or current month
 * up to and including today may be edited. Older months and future dates
 * are rejected defensively (the calendar UI also disables those cells).
 */
export function setEntry(habitId, dateKey, value) {
  const parsed = typeof dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? new Date(dateKey + "T00:00:00Z") : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateKey || !isDateEditable(dateKey)) {
    console.warn("Habit Mountain: refused to set an entry outside the two-month editable range.", dateKey);
    return false;
  }
  if (typeof habitId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(habitId) || (Object.hasOwn(Object.prototype, habitId) || habitId === "prototype")) return false;
  const numeric = n => typeof n === "number" && Number.isFinite(n) && n >= 0;
  if (!(value == null || value === "" || typeof value === "boolean" || numeric(value) || (Array.isArray(value) && value.every(numeric)))) return false;
  const state = loadState();
  const habit = state.habits.find((h) => h.id === habitId);
  if (habit && (habit.deletedAt || completedOn(habit) || habitBreakFilter(habit)(dateKey))) return false;
  if (!state.entries[habitId]) state.entries[habitId] = {};

  const isEmptySets = Array.isArray(value) && value.length === 0;
  if (value === false || value === null || value === undefined || value === "" || isEmptySets) {
    delete state.entries[habitId][dateKey];
  } else {
    state.entries[habitId][dateKey] = value;
  }
  return saveState(state);
}

export function clearEntry(habitId, dateKey) {
  return setEntry(habitId, dateKey, null);
}
