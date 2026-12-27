let hideTimer = null;
export function dismissToast() {
  clearTimeout(hideTimer);
  const toast = document.getElementById("app-toast");
  if (toast) {
    toast.classList.remove("is-visible");
    toast.textContent = "";
  }
}

export function showToast(message, { error = false } = {}) {
  let toast = document.getElementById("app-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "app-toast";
    toast.className = "app-toast";
    document.body.appendChild(toast);
  }

  toast.setAttribute("role", error ? "alert" : "status");
  toast.textContent = message;

  // Remove -> reflow -> re-add so back-to-back toasts (e.g. two achievements
  // unlocked in quick succession) replay the pop-in transition each time,
  // instead of silently staying in the already-visible state.
  toast.classList.remove("is-visible");
  void toast.offsetWidth;
  requestAnimationFrame(() => {
    toast.classList.add("is-visible");
  });

  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    toast.classList.remove("is-visible");
  }, error ? 5500 : 2600);
}
