import { escapeHtml } from "../logic/text.js";
import { loadState, saveState, validateBackup, importState, restoreBackup, resetState, getBackupInfo, getRecoveryRaw, getStorageStatus } from "../state/storage.js";
import { getHabits, restoreHabit, deleteHabitPermanently } from "../state/habits.js";
import { openConfirm } from "../components/modal.js";
import { showToast, dismissToast } from "../components/toast.js";
import { startOnboarding } from "../components/onboarding.js";
import { UNITS, UNIT_ICONS } from "../logic/units.js";
import { gearIllustration, iconTheme, iconUnit, iconBell, iconDownload, iconUpload, iconTrash, iconInfo, iconChevronDown, iconHelp, todayAvatarIcon } from "../illustrations.js";

const APP_VERSION = "2.1.2";
let disposeUnitDropdown = null;

function updateSettings(patch) {
  const state = loadState();
  Object.assign(state.meta.settings, patch);
  return saveState(state);
}

export function renderSettingsView(container) {
  disposeUnitDropdown?.();
  disposeUnitDropdown = null;
  const { settings } = loadState().meta;
  const storageStatus = getStorageStatus();
  const backup = getBackupInfo();
  const recoveryRaw = getRecoveryRaw();
  // Most recently deleted first — deleteHabit() (state/habits.js) only
  // sets deletedAt, the entries/habit object itself are untouched, so
  // there's always a real record to show here for as long as the habit
  // isn't permanently removed via deleteHabitPermanently() below.
  const deletedHabits = getHabits({ includeDeleted: true, includeCompleted: true })
    .filter((h) => h.deletedAt)
    .sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));

  container.innerHTML = `
    <section class="view">
      <div class="view-header">
        <h1>Настройки</h1>
      </div>

      <div class="illustration-frame illustration-frame--accent">${gearIllustration()}</div>

      <h2 class="section-heading">Оформление</h2>
      <div class="card settings-row">
        <span class="settings-row-icon">${iconTheme()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title" id="settings-theme-label">Тема</div>
          <div class="settings-row-desc">Светлая, тёмная или как в системе</div>
        </div>
        <div class="segmented settings-theme-picker" id="theme-picker" role="group" aria-labelledby="settings-theme-label">
          <button type="button" data-value="light" class="${settings.theme === "light" ? "is-active" : ""}" aria-pressed="${settings.theme === "light"}">Светлая</button>
          <button type="button" data-value="system" class="${settings.theme === "system" ? "is-active" : ""}" aria-pressed="${settings.theme === "system"}">Авто</button>
          <button type="button" data-value="dark" class="${settings.theme === "dark" ? "is-active" : ""}" aria-pressed="${settings.theme === "dark"}">Тёмная</button>
        </div>
      </div>

      <h2 class="section-heading">Привычки</h2>
      <div class="card settings-row">
        <span class="settings-row-icon">${iconUnit()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title" id="settings-unit-label">Единица измерения по умолчанию</div>
          <div class="settings-row-desc">Подставляется в форму новой числовой привычки</div>
        </div>
        <div class="settings-dropdown" id="default-unit-dropdown">
          <button type="button" class="settings-dropdown-trigger" id="default-unit-trigger" aria-haspopup="listbox" aria-expanded="false" aria-controls="default-unit-menu" aria-label="Единица измерения по умолчанию: ${escapeHtml(settings.defaultUnit)}">
            <span class="settings-dropdown-trigger-icon">${Object.hasOwn(UNIT_ICONS, settings.defaultUnit) ? UNIT_ICONS[settings.defaultUnit] : ""}</span>
            <span class="settings-dropdown-trigger-label">${escapeHtml(settings.defaultUnit)}</span>
            <span class="settings-dropdown-chevron">${iconChevronDown()}</span>
          </button>
          <div class="settings-dropdown-menu" id="default-unit-menu" role="listbox" aria-labelledby="settings-unit-label" hidden>
            ${UNITS.map(
              (u) => `
              <button type="button" role="option" class="settings-dropdown-option${u === settings.defaultUnit ? " is-selected" : ""}" data-value="${u}" aria-selected="${u === settings.defaultUnit}" tabindex="-1">
                <span class="settings-dropdown-option-icon" aria-hidden="true">${UNIT_ICONS[u] || ""}</span>
                <span class="settings-dropdown-option-label">${u}</span>
              </button>`
            ).join("")}
          </div>
        </div>
      </div>

      ${deletedHabits.length > 0 ? deletedHabitsSectionHtml(deletedHabits) : ""}

      <h2 class="section-heading">Уведомления</h2>
      <div class="card settings-row">
        <span class="settings-row-icon">${iconBell()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title" id="notifications-label">Напоминания</div>
          <div class="settings-row-desc">Приложение без сервера — фоновые пуш-напоминания недоступны, но можно включить локальное уведомление-подтверждение</div>
        </div>
        <button type="button" class="settings-toggle ${settings.notificationsEnabled ? "is-on" : ""}" id="notifications-toggle" aria-labelledby="notifications-label" aria-pressed="${settings.notificationsEnabled}">
          <span class="settings-toggle-knob"></span>
        </button>
      </div>

      <h2 class="section-heading">Данные</h2>
      ${storageStatus.blocked ? `<div class="card settings-row"><p class="modal-message" role="alert">${escapeHtml(storageStatus.message)}</p></div>` : ""}
      <div class="card settings-row">
        <span class="settings-row-icon">${iconDownload()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title">Экспорт данных</div>
          <div class="settings-row-desc">Скачать все привычки и отметки в файле .json</div>
        </div>
        <button type="button" class="btn" id="export-data-btn" aria-label="Скачать экспорт данных">Скачать</button>
      </div>

      <div class="card settings-row">
        <span class="settings-row-icon">${iconUpload()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title">Импорт данных</div>
          <div class="settings-row-desc">Загрузить ранее экспортированный .json — заменит текущие данные на этом устройстве</div>
        </div>
        <button type="button" class="btn" id="import-data-btn" aria-label="Загрузить резервную копию данных">Загрузить</button>
        <input type="file" id="import-file-input" accept="application/json,.json" hidden />
      </div>

      ${backup ? `<div class="card settings-row">
        <span class="settings-row-icon">${iconUpload()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title">Резервная копия перед импортом</div>
          <div class="settings-row-desc">Привычек: ${backup.habitsCount}. Восстановление заменит текущие данные.</div>
        </div>
        <button type="button" class="btn" id="restore-backup-btn">Вернуть</button>
      </div>` : ""}
      ${recoveryRaw !== null ? `<div class="card settings-row">
        <span class="settings-row-icon">${iconDownload()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title">Сохранённые исходные данные</div>
          <div class="settings-row-desc">Скачайте исходный файл перед восстановлением.</div>
        </div>
        <button type="button" class="btn" id="export-recovery-btn">Скачать</button>
      </div>` : ""}
      <div class="card settings-row settings-row-danger">
        <span class="settings-row-icon settings-row-icon--danger">${iconTrash()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title">Сбросить аккаунт</div>
          <div class="settings-row-desc">Удаляет все привычки, отметки, ачивки и испытания без возможности восстановления</div>
        </div>
        <button type="button" class="btn btn-danger" id="reset-account-btn">Сбросить</button>
      </div>

      <h2 class="section-heading">Обучение</h2>
      <div class="card settings-row">
        <span class="settings-row-icon">${iconHelp()}</span>
        <div class="settings-row-label">
          <div class="settings-row-title">Показать обучение заново</div>
          <div class="settings-row-desc">Пройти интерактивный тур по приложению ещё раз</div>
        </div>
        <button type="button" class="btn" id="replay-onboarding-btn">Показать</button>
      </div>

      <h2 class="section-heading">О приложении</h2>
      <div class="card settings-row">
        <span class="settings-row-icon">${iconInfo()}</span>
        <div class="settings-about-text">
          <p class="modal-message">Habit Mountain ${APP_VERSION} — трекер привычек с горой прогресса, испытаниями и достижениями. Данные хранятся только на этом устройстве (localStorage), приложение работает офлайн и устанавливается как обычное приложение.</p>
          <p class="settings-about-credit">Приложение разработано Капустиным Николаем</p>
        </div>
      </div>
    </section>
  `;

  wireSettings(container);
}

/**
 * "Удалённые привычки" — only rendered when there's at least one (see the
 * ternary in renderSettingsView() above). Each row is a soft-deleted habit
 * (state/habits.js's deleteHabit()): its entries were never touched, so
 * "Восстановить" just clears deletedAt and it's back in every active view
 * exactly as it was; "Удалить навсегда" is the one place left that still
 * does a real, irreversible wipe (deleteHabitPermanently()).
 */
function deletedHabitsSectionHtml(deletedHabits) {
  const rows = deletedHabits
    .map(
      (habit) => `
      <div class="card settings-deleted-habit-row" data-habit-id="${escapeHtml(habit.id)}">
        <div class="settings-row" style="margin-bottom: var(--space-3)">
          ${todayAvatarIcon(habit)}
          <div class="settings-row-label">
            <div class="settings-row-title">${escapeHtml(habit.name)}</div>
            <div class="settings-row-desc">Удалена ${new Date(habit.deletedAt).toLocaleDateString("ru-RU")} — история сохранена</div>
          </div>
        </div>
        <div class="settings-deleted-habit-actions">
          <button type="button" class="btn" data-action="restore" aria-label="Восстановить привычку «${escapeHtml(habit.name)}»">Восстановить</button>
          <button type="button" class="btn btn-danger" data-action="delete-forever" aria-label="Удалить навсегда привычку «${escapeHtml(habit.name)}»">Удалить навсегда</button>
        </div>
      </div>`
    )
    .join("");
  return `
    <h2 class="section-heading">Удалённые привычки</h2>
    ${rows}`;
}

function wireSettings(container) {
  container.querySelectorAll("#theme-picker button").forEach((btn) => {
    btn.addEventListener("click", () => updateSettings({ theme: btn.dataset.value }));
  });

  wireUnitDropdown(container);

  container.querySelector("#notifications-toggle").addEventListener("click", async () => {
    const state = loadState();
    const turningOn = !state.meta.settings.notificationsEnabled;
    if (turningOn && "Notification" in window) {
      const permission = await Notification.requestPermission().catch(() => "denied");
      if (permission === "granted") {
        if (updateSettings({ notificationsEnabled: true })) {
          new Notification("Habit Mountain", { body: "Напоминания включены — так будет выглядеть уведомление." });
        }
        return;
      } else {
        showToast("Уведомления заблокированы в браузере");
        return;
      }
    }
    updateSettings({ notificationsEnabled: turningOn });
  });

  const download = (raw, tag) => {
    const blob = new Blob([raw], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `habit-mountain-${tag}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Файл подготовлен к скачиванию");
  };
  container.querySelector("#export-data-btn").addEventListener("click", () => {
    if (getStorageStatus().blocked) {
      const raw = getRecoveryRaw();
      if (raw !== null) download(raw, "recovery");
      else showToast("Хранилище недоступно. Экспорт отменён.", { error: true });
      return;
    }
    download(JSON.stringify(loadState(), null, 2), "export");
  });
  container.querySelector("#export-recovery-btn")?.addEventListener("click", () => {
    const raw = getRecoveryRaw();
    if (raw !== null) download(raw, "recovery");
  });
  container.querySelector("#restore-backup-btn")?.addEventListener("click", () => {
    openConfirm({
      title: "Восстановить резервную копию?",
      message: "Текущие данные будут заменены резервной копией. Исходное состояние будет сохранено отдельно для скачивания.",
      confirmLabel: "Восстановить",
      onConfirm: () => { if (restoreBackup()) showToast("Резервная копия восстановлена"); },
    });
  });

  container.querySelector("#import-data-btn").addEventListener("click", () => {
    container.querySelector("#import-file-input").click();
  });

  container.querySelector("#import-file-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // lets picking the exact same file again re-fire "change"
    if (!file) return;

    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (err) {
      showToast("Не удалось прочитать файл — импорт отменён. Данные не изменены.", { error: true });
      return;
    }
    let imported;
    try {
      imported = validateBackup(parsed);
    } catch (err) {
      showToast(err.message + " Импорт отменён.", { error: true });
      return;
    }

    dismissToast();
    openConfirm({
      title: "Заменить текущие данные?",
      message: `Импорт заменит ВСЁ, что сейчас есть в приложении на этом устройстве (привычек в файле: ${imported.habits.length}). Перед заменой будет создана и проверена резервная копия. Если место закончилось, импорт будет отменён.`,
      confirmLabel: "Заменить",
      danger: true,
      onConfirm: () => {
        if (importState(parsed)) {
          showToast("Данные импортированы. Резервная копия сохранена.");
          // Reload only after the durable commit. Existing lifecycle uses
          // fresh module state after import (month/onboarding flags).
          location.reload();
        }
      },
    });
  });

  container.querySelectorAll(".settings-deleted-habit-row").forEach((row) => {
    const habitId = row.dataset.habitId;
    const name = row.querySelector(".settings-row-title").textContent;

    row.querySelector('[data-action="restore"]').addEventListener("click", () => {
      if (restoreHabit(habitId)) showToast(`«${name}» восстановлена`);
    });

    row.querySelector('[data-action="delete-forever"]').addEventListener("click", () => {
      openConfirm({
        title: "Удалить навсегда?",
        message: `Привычка «${name}» и вся её история будут удалены безвозвратно. Это нельзя отменить.`,
        confirmLabel: "Удалить навсегда",
        danger: true,
        onConfirm: () => {
          deleteHabitPermanently(habitId);
        },
      });
    });
  });

  container.querySelector("#reset-account-btn").addEventListener("click", () => {
    openConfirm({
      title: "Сбросить аккаунт?",
      message: "Все привычки, отметки, ачивки и испытания будут удалены безвозвратно. Это нельзя отменить.",
      confirmLabel: "Сбросить",
      danger: true,
      onConfirm: () => {
        if (resetState()) location.reload();
      },
    });
  });

  // force: true — runs regardless of meta.onboardingCompleted, since this
  // is an explicit on-demand replay, not the first-run auto-trigger.
  container.querySelector("#replay-onboarding-btn").addEventListener("click", () => {
    startOnboarding({ force: true });
  });
}

// Custom listbox replacing a native <select> — a native select's own popup
// is drawn by the browser/OS (its highlight color, corner radius, etc. are
// entirely outside CSS's reach), so matching the app's rounded/soft-shadow/
// green-accent style requires a real custom widget instead.
function wireUnitDropdown(container) {
  const dropdown = container.querySelector("#default-unit-dropdown");
  const trigger = container.querySelector("#default-unit-trigger");
  const menu = container.querySelector("#default-unit-menu");
  const options = [...menu.querySelectorAll(".settings-dropdown-option")];

  const focusOption = (index) => {
    options.forEach((option, i) => option.tabIndex = i === index ? 0 : -1);
    options[index]?.focus({ preventScroll: true });
    options[index]?.scrollIntoView({ block: "nearest", behavior: "instant" });
  };

  const close = ({ restoreFocus = false } = {}) => {
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    dropdown.classList.remove("is-open");
    options.forEach(option => option.tabIndex = -1);
    document.removeEventListener("pointerdown", onOutside);
    window.removeEventListener("hashchange", onRouteChange);
  };
  const onOutside = (e) => {
    if (!dropdown.contains(e.target)) close();
  };
  const onRouteChange = () => close();
  disposeUnitDropdown = () => close();

  const open = () => {
    if (!menu.hidden) return;
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    dropdown.classList.add("is-open");
    document.addEventListener("pointerdown", onOutside);
    window.addEventListener("hashchange", onRouteChange);
    const selectedIndex = options.findIndex(option => option.getAttribute("aria-selected") === "true");
    focusOption(Math.max(0, selectedIndex));
  };

  trigger.addEventListener("click", () => {
    if (menu.hidden) open();
    else close({ restoreFocus: true });
  });
  trigger.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open();
    } else if (e.key === "Escape") close({ restoreFocus: true });
  });

  menu.addEventListener("keydown", (e) => {
    const index = options.indexOf(document.activeElement);
    let nextIndex = index;
    if (e.key === "ArrowDown") nextIndex = Math.min(options.length - 1, index + 1);
    else if (e.key === "ArrowUp") nextIndex = Math.max(0, index - 1);
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = options.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close({ restoreFocus: true });
      return;
    } else return; // native buttons handle Enter and Space
    e.preventDefault();
    focusOption(nextIndex);
  });

  dropdown.addEventListener("focusout", (e) => {
    if (!menu.hidden && (!dropdown.contains(e.relatedTarget) || (e.relatedTarget === trigger && menu.contains(e.target)))) {
      // Allow normal Tab/Shift+Tab navigation to finish before collapsing.
      queueMicrotask(() => {
        if (!menu.contains(document.activeElement)) close();
      });
    }
  });

  options.forEach((opt) => {
    opt.addEventListener("click", () => {
      // Close before state mutation replaces the settings subtree, to avoid
      // orphaned document handlers and restore focus to the new trigger.
      close({ restoreFocus: true });
      updateSettings({ defaultUnit: opt.dataset.value });
      container.querySelector("#default-unit-trigger")?.focus({ preventScroll: true });
    });
  });
}
