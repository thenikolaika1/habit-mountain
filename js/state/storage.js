// localStorage persistence layer + tiny pub/sub so views can re-render after
// any mutation without a framework. All reads/writes to the app's data MUST
// go through loadState()/saveState() so schema shape stays consistent.

import { addDaysToKey, dateKeyFromDate, EDITABLE_WINDOW_DAYS, todayKey } from "../logic/dateUtils.js";

const STORAGE_KEY = "habit-mountain:v1";
const SCHEMA_VERSION = 3;
const BACKUP_KEY = STORAGE_KEY + ":pre-import";
const RECOVERY_KEY = STORAGE_KEY + ":displaced";
const OWN_KEYS = [BACKUP_KEY, RECOVERY_KEY, STORAGE_KEY];

const DEFAULT_ICONS = ["⭐", "🌱", "💧", "📚", "🏃", "🧘", "🎯", "☀️"];
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function emptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    habits: [],
    entries: {},
    meta: {
      firstAscentStart: null,
      unlockedAchievements: {},
      completedChallenges: {},
      incompleteChallenges: {},
      lastSeenMonth: null,
      // "YYYY-MM" of the month the summit-celebration confetti (js/
      // components/summitCelebration.js) was last shown for, or null —
      // same nullable-monthKey shape as lastSeenMonth above, just a
      // separate flag since the two fire on unrelated conditions (a new
      // month starting vs. reaching 100% within the current one).
      summitCelebrationShownMonth: null,
      // False only here (emptyState() — a genuinely first-ever visit, or a
      // raw save so old/malformed it has no meta object at all, see the
      // migrate() comment below) — this is the one flag whose "unset"
      // default must mean "show the onboarding tour", not "already seen".
      onboardingCompleted: false,
      settings: { theme: "system", notificationsEnabled: false, defaultUnit: "раз" },
    },
  };
}

function recoverFirstAscentStart(habits, entries) {
  const today = todayKey();
  const createdDays = habits.map(({ createdAt }) => dateKeyFromDate(new Date(createdAt)));
  if (!createdDays.length || createdDays.some((day) => !DATE_KEY.test(day) || day > today)) {
    return false;
  }
  const firstDay = createdDays.reduce((first, day) => (day < first ? day : first));
  const monthStart = firstDay.slice(0, 7) + "-01";
  // An older entry can be the only remaining evidence of a previous month.
  const earliestBackfill = new Map(habits.map((habit, index) => [
    habit.id,
    addDaysToKey(createdDays[index], 1 - EDITABLE_WINDOW_DAYS),
  ]));
  const hasOlderEntries = Object.entries(entries).some(([id, days]) => {
    const earliest = earliestBackfill.get(id) ?? monthStart;
    return Object.keys(days || {}).some((day) => DATE_KEY.test(day) && day < monthStart && day < earliest);
  });
  if (hasOlderEntries) return false;
  return firstDay;
}

// Exported so settingsView.js's "Импорт данных" can run an uploaded export
// file through the exact same defensive validation loadState() applies to
// whatever's already in localStorage — an imported file is just as
// untrusted as raw localStorage content (hand-edited, from an older
// version, or genuinely corrupt), so it must never be trusted verbatim.
function migrateCompletionBreaks(value) {
  if (!Array.isArray(value)) return [];
  const breaks = [];
  for (const period of value) {
    if (!period || typeof period.completedOn !== "string" || !DATE_KEY.test(period.completedOn)) continue;
    const { completedOn, resumedOn } = period;
    if (resumedOn !== null &&
        (typeof resumedOn !== "string" || !DATE_KEY.test(resumedOn) || resumedOn < completedOn)) continue;
    const previous = breaks.at(-1);
    if (previous && (previous.resumedOn === null || completedOn < previous.resumedOn)) continue;
    breaks.push({ completedOn, resumedOn });
  }
  return breaks;
}

export function migrate(raw) {
  // Manual, defensive migration — every field is individually type-checked
  // so older data (missing fields this version added) still loads cleanly
  // instead of throwing or silently losing everything.
  if (!raw || typeof raw !== "object") return emptyState();
  const state = emptyState();
  if (Array.isArray(raw.habits)) {
    state.habits = raw.habits.map((h, i) => ({
      ...h,
      ...(h.completionBreaks !== undefined && { completionBreaks: migrateCompletionBreaks(h.completionBreaks) }),
      icon: typeof h.icon === "string" && h.icon ? h.icon : DEFAULT_ICONS[i % DEFAULT_ICONS.length],
    }));
  }
  if (raw.entries && typeof raw.entries === "object") state.entries = raw.entries;
  if (raw.meta && typeof raw.meta === "object") {
    state.meta.unlockedAchievements =
      raw.meta.unlockedAchievements && typeof raw.meta.unlockedAchievements === "object"
        ? raw.meta.unlockedAchievements
        : {};
    state.meta.completedChallenges =
      raw.meta.completedChallenges && typeof raw.meta.completedChallenges === "object"
        ? raw.meta.completedChallenges
        : {};
    state.meta.incompleteChallenges =
      raw.meta.incompleteChallenges && typeof raw.meta.incompleteChallenges === "object"
        ? raw.meta.incompleteChallenges
        : {};
    state.meta.lastSeenMonth = typeof raw.meta.lastSeenMonth === "string" ? raw.meta.lastSeenMonth : null;
    state.meta.summitCelebrationShownMonth =
      typeof raw.meta.summitCelebrationShownMonth === "string" ? raw.meta.summitCelebrationShownMonth : null;
    // Unlike every other field above (which fall back to a fresh default
    // when missing), this one inverts: a *missing* onboardingCompleted
    // means "this save predates the onboarding feature" — an existing
    // user, who must NOT suddenly see a first-run tour after an update —
    // so it defaults to true (already seen), not false. The only way this
    // legitimately comes out false is an explicit stored `false`, meaning
    // a genuinely new install that reloaded before finishing/skipping the
    // tour — that one real case must keep showing it.
    state.meta.onboardingCompleted = raw.meta.onboardingCompleted !== false;
    const rawSettings = raw.meta.settings && typeof raw.meta.settings === "object" ? raw.meta.settings : {};
    state.meta.settings = {
      theme: ["system", "light", "dark"].includes(rawSettings.theme) ? rawSettings.theme : "system",
      notificationsEnabled: rawSettings.notificationsEnabled === true,
      defaultUnit: typeof rawSettings.defaultUnit === "string" && rawSettings.defaultUnit ? rawSettings.defaultUnit : "раз",
    };
  }
  // Recover the first climb even if its month ended before the app updated.
  const start = raw.meta?.firstAscentStart;
  if (typeof start === "string" && DATE_KEY.test(start)) {
    state.meta.firstAscentStart = start;
  } else if (start === false || state.habits.length || Object.keys(state.entries).length) {
    state.meta.firstAscentStart = recoverFirstAscentStart(state.habits, state.entries);
  }
  return state;
}

// Validate the entire untrusted document before migration. Legacy exports
// (v1/v2/unversioned) may omit optional metadata, not the habit/entry tables.
// An entry's historical value type need not match today's habit type.
const own = (obj, key) => Object.hasOwn(obj, key);
const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const safeId = (v) => typeof v === "string" && /^[a-zA-Z0-9_-]+$/.test(v) &&
  !Object.hasOwn(Object.prototype, v) && v !== "prototype";
const number = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const dateKey = (v) => {
  if (typeof v !== "string" || !DATE_KEY.test(v)) return false;
  const parsed = new Date(v + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
};
const dateTime = (v) => typeof v === "string" && v.length > 0 && Number.isFinite(Date.parse(v));
const month = (v) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const invalid = () => { throw new Error("Файл содержит некорректные или неполные данные Habit Mountain."); };
const optional = (obj, key, check) => !own(obj, key) || check(obj[key]);

export function validateBackup(raw) {
  if (!record(raw) || !Array.isArray(raw.habits) || !record(raw.entries)) invalid();
  if (raw.schemaVersion !== undefined && ![1, 2, SCHEMA_VERSION].includes(raw.schemaVersion)) {
    throw new Error("Эта версия резервной копии не поддерживается. Данные не изменены.");
  }
  if (raw.schemaVersion === SCHEMA_VERSION && (!record(raw.meta) || !record(raw.meta.settings))) invalid();
  const ids = new Set();
  for (const h of raw.habits) {
    if (!record(h) || !safeId(h.id) || ids.has(h.id) || typeof h.name !== "string" || !h.name.trim() ||
        !["boolean", "numeric"].includes(h.type) || !dateTime(h.createdAt)) invalid();
    ids.add(h.id);
    if (!optional(h, "unit", v => typeof v === "string") ||
        !optional(h, "description", v => typeof v === "string") ||
        !optional(h, "icon", v => typeof v === "string") ||
        !optional(h, "color", v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) ||
        !optional(h, "archived", v => typeof v === "boolean") ||
        !optional(h, "deletedAt", v => v === null || dateTime(v)) ||
        !optional(h, "target", v => v === null || number(v))) invalid();
    if (own(h, "completionBreaks")) {
      if (!Array.isArray(h.completionBreaks) || h.completionBreaks.some(p => !record(p) ||
          !dateKey(p.completedOn) || !(p.resumedOn === null || dateKey(p.resumedOn))) ||
          migrateCompletionBreaks(h.completionBreaks).length !== h.completionBreaks.length) invalid();
    }
    if (!optional(h, "deletionGaps", v => Array.isArray(v) && v.every(g => record(g) &&
      dateKey(g.after) && dateKey(g.before) && g.after <= g.before))) invalid();
  }
  for (const [id, days] of Object.entries(raw.entries)) {
    // Legacy data can contain historical entries for removed habits; retain
    // them rather than silently discard a previously exportable history.
    if (!safeId(id) || !record(days)) invalid();
    for (const [day, value] of Object.entries(days)) {
      if (!dateKey(day) || !(typeof value === "boolean" || number(value) ||
        (Array.isArray(value) && value.every(number)))) invalid();
    }
  }
  if (own(raw, "meta")) {
    const m = raw.meta;
    if (!record(m) || !optional(m, "firstAscentStart", v => v === null || v === false || dateKey(v)) ||
      !optional(m, "lastSeenMonth", v => v === null || month(v)) ||
      !optional(m, "summitCelebrationShownMonth", v => v === null || month(v)) ||
      !optional(m, "onboardingCompleted", v => typeof v === "boolean")) invalid();
    for (const key of ["unlockedAchievements", "completedChallenges", "incompleteChallenges"]) {
      if (!own(m, key)) continue;
      if (!record(m[key])) invalid();
      for (const [id, item] of Object.entries(m[key])) {
        if (!safeId(id) || !record(item)) invalid();
        if (key === "incompleteChallenges") {
          if (!month(item.monthKey) || !number(item.progress) || item.progress > 1 || !dateTime(item.endedAt)) invalid();
        } else if (!dateTime(item.unlockedAt) ||
          (key === "completedChallenges" && !optional(item, "monthKey", month))) invalid();
      }
    }
    if (own(m, "settings")) {
      const q = m.settings;
      if (!record(q) || !optional(q, "theme", v => ["system","light","dark"].includes(v)) ||
        !optional(q, "notificationsEnabled", v => typeof v === "boolean") ||
        !optional(q, "defaultUnit", v => typeof v === "string" && v.length > 0)) invalid();
    }
  }
  return migrate(raw);
}

const clone = value => JSON.parse(JSON.stringify(value));
let cachedState = null;
let cachedRaw = null;
let status = { blocked: false, code: null };
const subscribers = new Set();
const errorSubscribers = new Set();
const drafts = new WeakMap();
let notifying = false;
let pendingNotify = false;

const MESSAGES = {
  unavailable: "Хранилище недоступно. Последние сохранённые данные не изменены.",
  corrupt: "Данные не удалось прочитать. Запись заблокирована. Откройте Настройки → Данные для восстановления.",
  write: "Не удалось сохранить. Проверьте свободное место и повторите попытку. Последние сохранённые данные не изменены.",
  conflict: "Данные изменились в другой вкладке. Повторите действие с актуальными данными.",
  backup: "Не удалось создать проверенную резервную копию. Замена отменена.",
  invalid: "Не удалось сохранить: некорректные данные. Последнее сохранение не изменено.",
};
function fail(code) {
  for (const fn of errorSubscribers) {
    try { fn(MESSAGES[code]); } catch (err) { console.error(err); }
  }
  return false;
}
export function subscribeStorageErrors(fn) {
  errorSubscribers.add(fn);
  return () => errorSubscribers.delete(fn);
}
function readRaw() {
  return localStorage.getItem(STORAGE_KEY) ?? null;
}
function writeVerified(key, raw) {
  localStorage.setItem(key, raw);
  if (localStorage.getItem(key) !== raw) throw new Error("Storage verification failed");
}

// Read the latest durable value, including changes from another tab whose
// storage event has not yet arrived. A damaged document remains untouched.
function refresh() {
  let raw;
  try { raw = readRaw(); }
  catch (err) {
    const changed = !status.blocked || status.code !== "unavailable";
    status = { blocked: true, code: "unavailable" };
    if (!cachedState) cachedState = emptyState();
    if (changed) fail("unavailable");
    return;
  }
  if (cachedState && raw === cachedRaw && status.code !== "unavailable") return;
  const wasBlocked = status.blocked;
  cachedRaw = raw;
  if (raw === null) {
    cachedState = emptyState();
    status = { blocked: false, code: null };
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    cachedState = validateBackup(parsed);
    status = { blocked: false, code: null };
    // Preserve the existing first-ascent recovery persistence semantics.
    const start = cachedState.meta.firstAscentStart;
    if (typeof start === "string" && start !== parsed?.meta?.firstAscentStart) {
      try {
        if (readRaw() === raw) {
          const nextRaw = JSON.stringify(cachedState);
          writeVerified(STORAGE_KEY, nextRaw);
          cachedRaw = nextRaw;
        }
      } catch (err) { fail("write"); }
    }
  } catch (err) {
    if (!cachedState) cachedState = emptyState();
    cachedState.meta.onboardingCompleted = true;
    status = { blocked: true, code: "corrupt" };
    if (!wasBlocked) fail("corrupt");
  }
}

export function loadState() {
  refresh();
  const state = clone(cachedState);
  drafts.set(state, cachedRaw);
  return state;
}
export function getStorageStatus() {
  refresh();
  return { ...status, message: MESSAGES[status.code] || "" };
}
export function saveState(state) {
  const base = drafts.has(state) ? drafts.get(state) : cachedRaw;
  // The very first explicit seed (tests or initial state) has no draft.
  if (!cachedState || !drafts.has(state)) refresh();
  if (status.blocked) return fail(status.code);
  let current;
  try { current = readRaw(); } catch (err) { return fail("unavailable"); }
  if ((drafts.has(state) && current !== base) || current !== cachedRaw) {
    refresh();
    notifySubscribers();
    return fail("conflict");
  }
  try { validateBackup(state); } catch { return fail("invalid"); }
  try {
    const raw = JSON.stringify(state);
    if (raw === cachedRaw) return true;
    writeVerified(STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedState = clone(state);
    drafts.set(state, raw);
  } catch (err) {
    console.warn("Habit Mountain: failed to save state.", err);
    return fail("write");
  }
  notifySubscribers();
  return true;
}

export function getBackupInfo() {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (raw === null) return null;
    const backup = validateBackup(JSON.parse(raw));
    return { habitsCount: backup.habits.length };
  } catch { return null; }
}
export function getRecoveryRaw() {
  refresh();
  if (status.code === "corrupt") return cachedRaw;
  try { return localStorage.getItem(RECOVERY_KEY); } catch { return null; }
}

function replaceWithBackup(nextState, { restoring = false } = {}) {
  refresh();
  let oldRaw;
  try { oldRaw = readRaw(); } catch { return fail("unavailable"); }
  if (oldRaw !== cachedRaw) { refresh(); return fail("conflict"); }
  // Retain a previous recovery copy if the primary replacement fails.
  const backupKey = restoring || status.code === "corrupt" ? RECOVERY_KEY : BACKUP_KEY;
  let previousBackup = null;
  let stagedBackup = null;
  try {
    previousBackup = localStorage.getItem(backupKey);
    if (oldRaw !== null || !restoring) {
      stagedBackup = oldRaw ?? JSON.stringify(emptyState());
      writeVerified(backupKey, stagedBackup);
    }
  } catch (err) { return fail("backup"); }
  try {
    if (readRaw() !== oldRaw) {
      if (previousBackup !== null && localStorage.getItem(backupKey) === stagedBackup) {
        try { writeVerified(backupKey, previousBackup); } catch { /* preserve surviving copy */ }
      }
      refresh();
      return fail("conflict");
    }
    const nextRaw = JSON.stringify(nextState);
    writeVerified(STORAGE_KEY, nextRaw);
    cachedRaw = nextRaw;
    cachedState = clone(nextState);
    status = { blocked: false, code: null };
  } catch (err) {
    try {
      if (readRaw() === oldRaw && previousBackup !== null &&
          localStorage.getItem(backupKey) === stagedBackup) writeVerified(backupKey, previousBackup);
    } catch { /* Keep whichever verified recovery copy survived. */ }
    return fail("write");
  }
  notifySubscribers();
  return true;
}
export function importState(raw) {
  let next;
  try { next = validateBackup(raw); } catch { return false; }
  return replaceWithBackup(next);
}
export function restoreBackup() {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (raw === null) return false;
    return replaceWithBackup(validateBackup(JSON.parse(raw)), { restoring: true });
  } catch { return fail("backup"); }
}
export function resetState() {
  const previous = new Map();
  try {
    for (const key of OWN_KEYS) previous.set(key, localStorage.getItem(key));
    for (const key of OWN_KEYS) {
      localStorage.removeItem(key);
      if (localStorage.getItem(key) !== null) throw new Error("Storage removal failed");
    }
    cachedRaw = null;
    cachedState = emptyState();
    status = { blocked: false, code: null };
    notifySubscribers();
    return true;
  } catch {
    // localStorage has no multi-key transaction. If the primary survived,
    // restore removed recovery keys where possible without touching others.
    try {
      if (previous.has(STORAGE_KEY) && readRaw() === previous.get(STORAGE_KEY)) {
        for (const key of [BACKUP_KEY, RECOVERY_KEY]) {
          if (previous.get(key) != null && localStorage.getItem(key) === null) writeVerified(key, previous.get(key));
        }
      }
    } catch { /* No remaining storage access. */ }
    return fail("write");
  }
}

export function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}
function notifySubscribers() {
  if (notifying) { pendingNotify = true; return; }
  notifying = true;
  try {
    do {
      pendingNotify = false;
      for (const fn of subscribers) {
        try { fn(clone(cachedState)); }
        catch (err) { console.error("Habit Mountain: subscriber failed", err); }
      }
    } while (pendingNotify);
  } finally { notifying = false; }
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    refresh();
    notifySubscribers();
  });
}

export function generateId(prefix) {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${prefix}_${time}${rand}`;
}
