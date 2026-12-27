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
    toast.setAttribute("role", error ? "alert" : "status");
    toast.setAttribute("aria-atomic", "true");
    document.body.appendChild(toast);
  }

  toast.setAttribute("role", error ? "alert" : "status");
  toast.textContent = message;

  // A repeated message retargets the visible notification rather than
  // restarting its exit/entrance motion or forcing synchronous layout.
  toast.setAttribute("aria-atomic", "true");
  toast.classList.add("is-visible");

  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    toast.classList.remove("is-visible");
  }, error ? 5500 : 2600);
}
