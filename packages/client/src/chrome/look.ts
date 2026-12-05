// The shared look and behaviour of the page's own windows (Settings, Additions beyond the original, Layouts,
// Notifications, Play offline): the game's panel texture behind them, a title with the ✓ that closes, and
// Escape closing the front one (chrome/layers.ts). Defined once here; style.css draws `.townPanel` with
// `--panel-bg` (the texture darkened) and its frame (../icons.ts installFrame).
import { tr } from "../i18n/index.ts";
import { showMenuView } from "./layers.ts";

/**
 * The panels' backing: the owner's panel texture (/res/ui/panel.png, ../icons.ts installFrame), set once on the
 * page as `--menu-bg` (every panel of ours inherits it: the menu, chat, My notes, the windows), and given as a
 * CSS `url(...)` (null without it: the panels keep a plain dark brown).
 */
let backing: Promise<string | null> | null = null;
export function dialogBacking(): Promise<string | null> {
  backing ??= fetch("/res/ui%2Fpanel.png", { method: "HEAD" })
    .then((r) => {
      if (!r.ok) return null;
      const url = "url(/res/ui%2Fpanel.png)";
      document.documentElement.style.setProperty("--menu-bg", url);
      return url;
    })
    .catch(() => null);
  return backing;
}

export interface PageWindow {
  readonly box: HTMLDivElement;
  /** Takes it down (its `onClose` runs). */
  close(): void;
}

/** The open page windows, the front one last. */
const open: PageWindow[] = [];

/**
 * A page window over the game: `<div class="townPanel {className}">` with a head (the title, `head`'s
 * extra buttons, the ✓ that closes) and `body` under it; on the page at once.
 */
export function pageWindow(className: string, title: string, body: string, opts: { head?: string; onClose?: () => void; nested?: boolean } = {}): PageWindow {
  const box = document.createElement("div");
  box.className = `townPanel ${className}`;
  box.innerHTML = `<div class="head"><b>${title}</b>${opts.head ?? ""}<button data-x data-ico="ok">${tr("Close")}</button></div>${body}`;
  void dialogBacking();
  const win: PageWindow = {
    box,
    close() {
      const i = open.indexOf(win);
      if (i < 0) return;
      open.splice(i, 1);
      gone();
      box.remove();
      opts.onClose?.();
    },
  };
  // One of the menu views over the game (chrome/layers.ts: Escape and Back close the front one; a ☰ item's takes the place of the last).
  const gone = showMenuView(win, opts.nested);
  box.querySelector("[data-x]")!.addEventListener("click", () => win.close());
  open.push(win);
  document.body.appendChild(box);
  return win;
}
