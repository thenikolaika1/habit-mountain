// Minimal reusable bottom-sheet modal. No dialog element dependency (wider
// browser/PWA-webview compatibility) — just a fixed-position backdrop + sheet.

let activeModal = null;

// Preserve focus across the app's DOM replacement. An element reference
// handles ordinary close; stable IDs/data attributes handle a re-render.
const focusableSelector = 'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable="true"]';

function isFocusable(el) {
  return el instanceof HTMLElement && el.isConnected && !el.matches(":disabled") &&
    !el.closest("[inert],[hidden]") && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden";
}

function attributeSelector(name, value) {
  return `[${name}="${CSS.escape(value)}"]`;
}

let clickOrigin = null;
document.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target.closest(focusableSelector) : null;
  clickOrigin = target;
  queueMicrotask(() => { if (clickOrigin === target) clickOrigin = null; });
}, true);

export function captureFocus(el = clickOrigin || document.activeElement) {
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  const selectors = [];
  if (el.id) selectors.push("#" + CSS.escape(el.id));
  const tag = el.localName;
  const anchor = el.closest("[data-habit-id],[data-date-key]");
  const attrs = ["data-action", "data-value", "data-date-key", "data-habit-id", "href", "aria-label"];
  const own = attrs.filter(name => el.hasAttribute(name))
    .map(name => attributeSelector(name, el.getAttribute(name))).join("");
  if (anchor && anchor !== el) {
    const name = anchor.hasAttribute("data-habit-id") ? "data-habit-id" : "data-date-key";
    const parent = attributeSelector(name, anchor.getAttribute(name));
    if (own) selectors.push(parent + " " + tag + own);
    if (el.classList.length) selectors.push(parent + " " + tag + "." + CSS.escape(el.classList[0]));
  }
  const group = el.parentElement?.closest("[id]");
  if (group && own) selectors.push("#" + CSS.escape(group.id) + " " + tag + own);
  if (own) selectors.push(tag + own);
  return { el, selectors };
}

export function restoreFocus(snapshot, { fallback = false } = {}) {
  const orig = snapshot?.el;
  if (isFocusable(orig)) {
    orig.focus({ preventScroll: true });
    if (document.activeElement === orig) return true;
  }
  for (const selector of snapshot?.selectors || []) {
    const matches = document.querySelectorAll(selector);
    if (matches.length === 1 && isFocusable(matches[0])) {
      matches[0].focus({ preventScroll: true });
      if (document.activeElement === matches[0]) return true;
    }
  }
  if (fallback) {
    const heading = document.querySelector("#view-container .view h1");
    if (heading && !heading.closest("[inert]")) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return true;
    }
  }
  return false;
}

// All blocking overlays (bottom sheets, onboarding, summit) share the
// focus/inert lifecycle. Nested overlays cannot accidentally unlock the app
// when an underlying sheet closes after a successful save.
const scopes = [];
const inertBefore = new Map();
let previousOverflow = "";

function topScope() {
  return scopes.reduce((top, scope) => !top || scope.priority >= top.priority ? scope : top, null);
}

function updateIsolation() {
  for (const [el, initial] of inertBefore) el.inert = initial;
  inertBefore.clear();
  const scope = topScope();
  if (!scope) {
    document.body.style.overflow = previousOverflow;
    return;
  }
  for (const child of document.body.children) {
    if (!(child instanceof HTMLElement) || child === scope.root ||
        child.id === "app-toast" || child.tagName === "SCRIPT") continue;
    inertBefore.set(child, child.inert);
    child.inert = true;
  }
  document.body.style.overflow = "hidden";
}

function tabbableElements(dialog) {
  return [...dialog.querySelectorAll(focusableSelector)]
    .filter(el => el.tabIndex >= 0 && isFocusable(el));
}

export function activateDialog({ root, dialog, opener = captureFocus(), initialFocus, onEscape, priority = 100 }) {
  if (scopes.length === 0) previousOverflow = document.body.style.overflow;
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.tabIndex = -1;
  const scope = { root, dialog, opener, priority };
  function focusFirst() {
    const target = dialog.querySelector(initialFocus || ".modal-close");
    (isFocusable(target) ? target : tabbableElements(dialog)[0] || dialog).focus({ preventScroll: true });
  }
  function onKeydown(e) {
    if (topScope() !== scope || e.defaultPrevented) return;
    if (e.key === "Escape" && onEscape) {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
      return;
    }
    if (e.key !== "Tab") return;
    const controls = tabbableElements(dialog);
    const focused = document.activeElement;
    const edge = e.shiftKey ? controls[0] : controls.at(-1);
    if (!controls.length || !controls.includes(focused) || focused === edge) {
      e.preventDefault();
      (e.shiftKey ? controls.at(-1) || dialog : controls[0] || dialog).focus({ preventScroll: true });
    }
  }
  function onFocusin(e) {
    if (topScope() === scope && !dialog.contains(e.target)) focusFirst();
  }
  scope.focusFirst = focusFirst;
  scopes.push(scope);
  updateIsolation();
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("focusin", onFocusin);
  if (topScope() === scope) focusFirst();
  return ({ restore = true } = {}) => {
    const index = scopes.indexOf(scope);
    if (index < 0) return;
    const wasTop = topScope() === scope;
    scopes.splice(index, 1);
    document.removeEventListener("keydown", onKeydown);
    document.removeEventListener("focusin", onFocusin);
    // If a nested dialog's underlying opener is being removed, inherit its
    // origin so final dismissal restores focus to the original screen.
    for (const other of scopes) {
      if (other.opener?.el && scope.dialog.contains(other.opener.el)) other.opener = scope.opener;
    }
    updateIsolation();
    if (restore && wasTop) {
      const underlying = topScope();
      if (underlying) {
        if (!restoreFocus(scope.opener)) underlying.focusFirst();
      } else restoreFocus(scope.opener, { fallback: true });
    }
  };
}

let titleSequence = 0;

export function openModal({ title, bodyHtml, onMount, onClose, initialFocus }) {
  // Confirmations replace the editing sheet as before; carry over the
  // editing sheet's opener rather than focusing a removed button.
  const opener = activeModal?.opener || captureFocus();
  activeModal?.close({ restore: false });
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";

  const sheet = document.createElement("div");
  sheet.className = "modal-sheet";
  const titleId = `modal-title-${++titleSequence}`;
  sheet.setAttribute("aria-labelledby", titleId);
  sheet.innerHTML = `
    <div class="modal-header">
      <h2 id="${titleId}"></h2>
      <button type="button" class="modal-close" aria-label="Закрыть">✕</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
  `;

  sheet.querySelector(".modal-header h2").textContent = title;
  backdrop.appendChild(sheet);
  document.body.appendChild(backdrop);

  // iOS keyboard and pinch zoom resize only the visual viewport. Track its
  // measured bounds so the scrollable sheet remains inside the visible area.
  const viewport = window.visualViewport;
  function syncViewport() {
    backdrop.style.setProperty("--modal-visible-height", `${viewport?.height ?? window.innerHeight}px`);
    backdrop.style.setProperty("--modal-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    backdrop.style.setProperty("--modal-viewport-left", `${viewport?.offsetLeft ?? 0}px`);
    backdrop.style.setProperty("--modal-viewport-width", `${viewport?.width ?? window.innerWidth}px`);
    const focused = document.activeElement;
    if (sheet.contains(focused) && focused.matches("input,textarea,select")) {
      const field = focused.getBoundingClientRect();
      const bounds = sheet.getBoundingClientRect();
      if (field.bottom > bounds.bottom - 12) sheet.scrollTop += field.bottom - bounds.bottom + 12;
      else if (field.top < bounds.top + 12) sheet.scrollTop -= bounds.top - field.top + 12;
    }
  }
  viewport?.addEventListener("resize", syncViewport);
  viewport?.addEventListener("scroll", syncViewport);
  window.addEventListener("resize", syncViewport);
  syncViewport();

  let release;
  let closed = false;
  const close = ({ restore = true } = {}) => {
    if (closed) return;
    closed = true;
    viewport?.removeEventListener("resize", syncViewport);
    viewport?.removeEventListener("scroll", syncViewport);
    window.removeEventListener("resize", syncViewport);
    backdrop.remove();
    if (activeModal === controller) activeModal = null;
    release?.({ restore });
    if (onClose) onClose();
  };
  backdrop.addEventListener("click", e => { if (e.target === backdrop) close(); });
  sheet.querySelector(".modal-close").addEventListener("click", close);
  const controller = { close, sheet, backdrop, opener };
  activeModal = controller;
  if (onMount) onMount(sheet, close);
  if (!closed) release = activateDialog({ root: backdrop, dialog: sheet, opener, initialFocus, onEscape: close });
  return controller;
}

export function closeModal() {
  if (activeModal) activeModal.close();
}

/**
 * A confirm/cancel dialog built on the same in-app modal, instead of the
 * browser's native window.confirm() — which is silently blocked (calling
 * it does nothing, no dialog, no return value change) inside a sandboxed
 * iframe without allow-modals, e.g. an embedded preview. This always
 * works, and matches the app's own styling.
 */
export function openConfirm({ title = "Подтвердите действие", message, confirmLabel = "Подтвердить", cancelLabel = "Отмена", danger = false, onConfirm }) {
  return openModal({
    title,
    initialFocus: "#confirm-cancel",
    bodyHtml: `
      <p class="modal-message"></p>
      <div class="modal-actions">
        <button type="button" class="btn btn-block" id="confirm-cancel"></button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"} btn-block" id="confirm-ok"></button>
      </div>
    `,
    onMount: (sheet, close) => {
      sheet.querySelector(".modal-message").textContent = message;
      sheet.querySelector("#confirm-cancel").textContent = cancelLabel;
      sheet.querySelector("#confirm-ok").textContent = confirmLabel;
      sheet.querySelector("#confirm-cancel").addEventListener("click", close);
      sheet.querySelector("#confirm-ok").addEventListener("click", () => {
        close();
        onConfirm();
      });
    },
  });
}
