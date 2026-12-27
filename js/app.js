import { subscribe, loadState, subscribeStorageErrors, getStorageStatus } from "./state/storage.js";
import { captureFocus, restoreFocus } from "./components/modal.js";
import { renderTabBar } from "./components/tabBar.js";
import { renderMountainView } from "./views/mountainView.js";
import { renderHabitsView } from "./views/habitsView.js";
import { renderCalendarView } from "./views/calendarView.js";
import { renderAchievementsView } from "./views/achievementsView.js";
import { renderChallengesView } from "./views/challengesView.js";
import { renderSettingsView } from "./views/settingsView.js";
import { maybeShowMonthRecap } from "./components/monthRecap.js";
import { startOnboarding, onOnboardingTick } from "./components/onboarding.js";
import { checkSummitCelebration } from "./components/summitCelebration.js";
import { showToast } from "./components/toast.js";
import { applyTheme } from "./logic/theme.js";

const viewContainer = document.getElementById("view-container");
const tabbarContainer = document.getElementById("tabbar-container");

function parseRoute(hash) {
  const clean = (hash || "#/progress").replace(/^#/, "") || "/progress";
  const parts = clean.split("/").filter(Boolean); // e.g. ['habits', 'hb_123']

  if (parts[0] === "habits" && parts[1]) {
    let habitId = parts[1];
    try { habitId = decodeURIComponent(habitId); } catch { /* invalid hash is handled as unknown habit */ }
    return { name: "habit-detail", habitId };
  }
  if (parts[0] === "habits") return { name: "habits" };
  if (parts[0] === "challenges") return { name: "challenges" };
  if (parts[0] === "achievements") return { name: "achievements" };
  if (parts[0] === "settings") return { name: "settings" };
  return { name: "progress" };
}

// Functional navigation should not replay entrance motion on every store
// update. Preserve keyboard focus across DOM replacement and scroll top only
// on a real route change (the habit calendar can then scroll to today's row).
let lastRouteKey = null;
let viewTransitionTimer = null;
let lastInput = "none";
document.addEventListener("pointerdown", () => { lastInput = "pointer"; }, true);
document.addEventListener("keydown", () => { lastInput = "keyboard"; }, true);

function render() {
  const focused = document.activeElement;
  const focusInApp = focused && document.querySelector("#app").contains(focused);
  const snapshot = focusInApp ? captureFocus(focused) : null;
  const focusWasOnTab = Boolean(focused?.closest("#tabbar-container"));
  applyTheme(loadState());

  const hash = location.hash || "#/progress";
  const route = parseRoute(hash);
  const routeKey = route.name + (route.habitId || "");
  const changedRoute = routeKey !== lastRouteKey;
  const wasMounted = lastRouteKey !== null;
  lastRouteKey = routeKey;
  clearTimeout(viewTransitionTimer);
  viewContainer.classList.remove("view-transition");
  if (changedRoute) viewContainer.scrollTop = 0;

  tabbarContainer.innerHTML = renderTabBar(hash.startsWith("#") ? hash : `#${hash}`);

  switch (route.name) {
    case "challenges":
      renderChallengesView(viewContainer);
      break;
    case "habits":
      renderHabitsView(viewContainer);
      break;
    case "habit-detail":
      renderCalendarView(viewContainer, { habitId: route.habitId });
      break;
    case "achievements":
      renderAchievementsView(viewContainer);
      break;
    case "settings":
      renderSettingsView(viewContainer);
      break;
    default:
      renderMountainView(viewContainer);
  }

  // A single short fade on pointer navigation only, no forced synchronous
  // layout or stagger. An intervening state update cancels the fade instead
  // of restarting it for freshly created children.
  if (changedRoute && wasMounted && lastInput === "pointer" &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    viewContainer.classList.add("view-transition");
    viewTransitionTimer = setTimeout(() => viewContainer.classList.remove("view-transition"), 200);
  }

  if (snapshot && !document.querySelector("#app").inert) {
    if (!changedRoute || focusWasOnTab) {
      if (!focused.isConnected) restoreFocus(snapshot, { fallback: lastInput === "keyboard" });
    } else if (lastInput === "keyboard") {
      restoreFocus(null, { fallback: true });
    }
  }

  // Unconditional, every render pass — a no-op whenever no tour is
  // running. Must run last: by this point the tab bar and the current
  // view have both already been fully rebuilt above, so onboarding always
  // sees the current DOM/route, never a stale pre-render snapshot.
  onOnboardingTick();

  // Same "every render pass, unconditional" slot — fires the confetti
  // overlay the moment ANY state mutation (a habit ticked on Привычки, a
  // day-detail save, anything) brings the current month's mountain to
  // 100%, regardless of which screen is showing. A no-op almost every
  // call (already shown this month, or not yet at 100%).
  checkSummitCelebration();
}

window.addEventListener("hashchange", render);
subscribe(render);
subscribeStorageErrors(message => showToast(message, { error: true }));

if (!location.hash) location.hash = "#/progress";
render();

// Runs once per app boot (not on every re-render) — shows a one-time recap
// of last month's mountain the first time the app is opened in a new
// calendar month, then marks that month as seen so it won't show again.
if (!getStorageStatus().blocked) maybeShowMonthRecap();

// Same "once per boot, after the first render()" slot as the recap above —
// no-ops immediately if the tour was already completed (js/state/
// storage.js's meta.onboardingCompleted). Placed after the initial
// render() call so the tab bar (step 1's target) already exists in the DOM.
if (!getStorageStatus().blocked) startOnboarding();

// Registered right away rather than gated on window.load: `register()` is
// async and doesn't compete with rendering, and waiting for `load` ties SW
// registration to every subresource on the page finishing — including the
// non-critical Google Fonts stylesheet (see index.html), which would delay
// (or on a broken connection, indefinitely stall) this offline-critical
// step for a purely cosmetic one.
if ("serviceWorker" in navigator) {
  // Auto-picks-up-updates: sw.js's install/activate handlers already call
  // self.skipWaiting()/self.clients.claim(), so a newly-pushed version
  // activates and takes over as soon as the browser notices sw.js changed
  // (checked on every registration, i.e. every app boot) — but that alone
  // only changes which SW *controls future fetches*, not what's already
  // sitting loaded in this page's memory (still running on the OLD cached
  // HTML/JS/CSS the cache-first fetch handler served it). Without this,
  // the update only becomes visible the NEXT time the app happens to be
  // relaunched (sometimes needing two relaunches — the first merely lets
  // the new SW finish installing in the background). "controllerchange"
  // fires exactly once when the new SW takes over, so reloading there
  // picks up the fresh version on this very launch instead of waiting for
  // a future one.
  //
  // Only wire this up if the page ALREADY had a controller the moment this
  // script started running — i.e. this is a returning visit, not this
  // browser's very first-ever load of the app. clients.claim() also fires
  // "controllerchange" the first time a brand new install activates (going
  // from no controller to one), which would otherwise trigger a pointless
  // reload for a page that has nothing stale to replace. `refreshing`
  // guards against a duplicate reload if the event somehow fired twice.
  if (navigator.serviceWorker.controller) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      location.reload();
    });
  }

  const registration = navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
  registration.catch((err) => {
    console.warn("Habit Mountain: service worker registration failed.", err);
  });

  function checkForUpdate() {
    if (document.visibilityState !== "visible" || !navigator.onLine || !navigator.serviceWorker.controller) return;
    registration.then((worker) => worker.update()).catch(() => {
      // The installed version remains available when the update request fails.
    });
  }

  document.addEventListener("visibilitychange", checkForUpdate);
  window.addEventListener("online", checkForUpdate);
}
