// A short message over the game that fades by itself.
export function flash(message: string) {
  const el = document.createElement("div");
  el.className = "fbFlash";
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}
