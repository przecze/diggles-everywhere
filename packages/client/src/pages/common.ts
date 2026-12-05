// Small pieces the pages share: a framed panel in the page's look, escaping, who the player is.
import { dialogBacking } from "../chrome/look.ts";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A panel of ours (style.css .townPanel, panels.css's frame): a head with the title and a close tick. */
export function panel(title: string, cls = "", onClose?: () => void): { box: HTMLDivElement; body: HTMLDivElement; close: () => void } {
  const box = document.createElement("div");
  box.className = `townPanel ${cls}`.trim();
  box.innerHTML = `<div class="head"><b>${esc(title)}</b>${onClose ? `<button data-x data-ico="ok" title="${esc(title)}"></button>` : ""}</div><div class="body"></div>`;
  void dialogBacking().then((url) => url && box.style.setProperty("--menu-bg", url));
  const close = () => {
    box.remove();
    onClose?.();
  };
  box.querySelector<HTMLButtonElement>("[data-x]")?.addEventListener("click", close);
  return { box, body: box.querySelector<HTMLDivElement>(".body")!, close };
}

export interface Who {
  name?: string;
  key?: string;
  role?: "owner" | "tester";
  lang?: string;
}
let who: Promise<Who> | null = null;
/** Who the gate says this is (nothing when there's no gate: the dev server). */
export function whoami(): Promise<Who> {
  who ??= fetch("/__whoami", { cache: "no-store" })
    .then((r) => (r.ok && (r.headers.get("content-type") ?? "").includes("json") ? r.json() : {}))
    .catch(() => ({}));
  return who;
}

/** The name this player goes by in games (their account's, else the one they typed last). */
export async function playerName(): Promise<string> {
  const w = await whoami();
  if (w.name) return w.name;
  try {
    return localStorage.getItem("app.playerName") ?? "";
  } catch {
    return "";
  }
}
export function rememberName(name: string) {
  try {
    localStorage.setItem("app.playerName", name);
  } catch {
    // this visit only
  }
}

/** The page's splash goes once the first screen is up. */
export function removeSplash() {
  const s = document.getElementById("splash");
  if (!s) return;
  s.style.transition = "opacity .25s";
  s.style.opacity = "0";
  setTimeout(() => s.remove(), 260);
  document.body.classList.remove("loading");
}
