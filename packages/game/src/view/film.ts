// The opening film. The original plays data/start.mov at every start of the program, before anything else is shown
// (the engine, the display's set-up: unless the config's `ShowFMV` is false, which it isn't by default): the film fills
// a black window (CPlayer, GOG's port's DirectShow player), Escape or Space let go stop it, and a second of black follows
// (Sleep(1000)) before the start screen. docs/engine-re.md "The opening film".
//
// Ours plays it over the start screen, which waits under it (no scene, no music), once per launch of the page: a tab or
// the installed app opened, not a reload or the way back to the menu from a game (sessionStorage). The film is the
// importer's streamable copy (tools/import: films/start.mp4; another installer's under lang/<locale>/films/), streamed
// from the page's /video/ (kit MenuContext.video). Escape, Space, Back or a tap stop it, as the original's keys did (a
// phone has none). A browser may refuse to start a film with sound before the page was touched: it plays silent then,
// with a speaker to tap for its sound. Scripted browsers (the probes, the UI catalog) see it only when the address asks
// for it (`film`, as `#menu?film`).
import { adoptCss } from "./css.ts";
import { pageLocale } from "./story.ts";

const CSS = `
.dgfilm{position:absolute;inset:0;z-index:3;background:#000;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:opacity .3s linear}
.dgfilm video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;pointer-events:none}
.dgfilm .snd{position:absolute;left:calc(16px + var(--safe-left,0px));bottom:calc(16px + var(--safe-bottom,0px));width:56px;height:56px;border-radius:50%;border:2px solid rgba(220,220,220,.55);background:rgba(0,0,0,.55);color:#ddd;display:none;align-items:center;justify-content:center;padding:0;cursor:pointer}
.dgfilm .snd.on{display:flex}
.dgfilm .snd svg{width:30px;height:30px}
`;

/** The speaker crossed out: the film plays without its sound. */
const SPEAKER_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>`;

const KEY = "dg.film";
/** How long a film may take to start before the start screen goes on without it (a slow line). */
const PATIENCE = 8000;

/** Whether this start of the start screen plays the film: the launch's first, or asked for by the address. */
export function filmDue(): boolean {
  const asked = /[?&#]film\b/.test(location.search + location.hash);
  if (asked) return true;
  if (new URLSearchParams(location.search).has("agent") || navigator.webdriver) return false;
  // A browser asked to save data (a metered line) is spared the 17 MB.
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return false;
  try {
    return !sessionStorage.getItem(KEY);
  } catch {
    return false;
  }
}

export interface Film {
  /** Over: the start screen goes on (at the end of the second of black, or at once when there was no film). */
  done: Promise<void>;
  freeze(on: boolean): void;
  /** The film's picture now, onto a note's screenshot. */
  paint(g: CanvasRenderingContext2D, w: number, h: number): void;
  stop(): void;
}

/**
 * Plays the film over `host` (the start screen's root). `video(name)` is its address; `muted()` the page's own sound
 * switch (a film started with the page's sound off stays silent); `tr` the interface's words.
 */
export function playFilm(host: HTMLElement, video: (name: string) => string, muted: () => boolean, tr: (t: string) => string): Film {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // (no storage: it plays at every start of the start screen)
  }
  adoptCss(CSS, "openingFilm");
  const layer = document.createElement("div");
  layer.className = "dgfilm";
  layer.dataset.el = "openingFilm";
  layer.setAttribute("aria-label", tr("The opening film"));
  const v = document.createElement("video");
  v.playsInline = true;
  v.preload = "auto";
  v.muted = muted();
  const snd = document.createElement("button");
  snd.type = "button";
  snd.className = "snd";
  snd.dataset.el = "filmSound";
  snd.title = tr("Sound on");
  snd.setAttribute("aria-label", tr("Sound on"));
  snd.innerHTML = SPEAKER_OFF;
  layer.append(v, snd);
  host.append(layer);

  let over = false;
  let frozen = false;
  let played = false;
  let wait = 0;
  let finish: () => void = () => {};
  const done = new Promise<void>((ok) => (finish = ok));
  const off = () => {
    window.removeEventListener("keydown", key, true);
    document.removeEventListener("visibilitychange", pace);
    clearTimeout(wait);
  };
  /** The end: the film's own, a key, a tap, or none to be had. After a film, the original's second of black. */
  const end = () => {
    if (over) return;
    over = true;
    off();
    v.pause();
    v.removeAttribute("src");
    v.load();
    snd.classList.remove("on");
    const black = played ? 1000 : 0;
    setTimeout(() => {
      finish();
      layer.style.opacity = "0";
      setTimeout(() => layer.remove(), 350);
    }, black);
  };
  // Escape or Space (the original's, let go: WM_KEYUP 0x1b / 0x20; here as they go down, as Back's Escape does). The
  // key goes on to the page's own listeners: it is the gesture that lets the start screen's music play.
  const key = (e: KeyboardEvent) => {
    if (over || (e.key !== "Escape" && e.key !== " ")) return;
    e.preventDefault();
    end();
  };
  window.addEventListener("keydown", key, true);
  layer.addEventListener("click", () => end());
  snd.addEventListener("click", (e) => {
    e.stopPropagation();
    v.muted = false;
    snd.classList.remove("on");
    if (!frozen && !document.hidden) void v.play().catch(() => {});
  });
  v.addEventListener("ended", end);
  v.addEventListener("error", end);
  v.addEventListener("playing", () => ((played = true), clearTimeout(wait)));

  /** Plays; a browser that refuses a film with sound before the page was touched gets it silent, with the speaker. */
  const start = () =>
    v.play().catch((err: unknown) => {
      if (over || (err as { name?: string })?.name !== "NotAllowedError" || v.muted) return;
      v.muted = true;
      snd.classList.add("on");
      void v.play().catch(() => end());
    });
  /**
   * It runs only while it is seen: a note held over it or the page hidden (a tab opened in the back, the phone put
   * away) pause it, as a single player's game holds its clock. A film that doesn't come within its patience, counted
   * only while it is seen, lets the start screen go on.
   */
  function pace() {
    clearTimeout(wait);
    const seen = !frozen && !document.hidden;
    if (seen && !played && !over) wait = window.setTimeout(() => !played && end(), PATIENCE);
    if (over || !v.getAttribute("src")) return;
    if (seen) void start();
    else v.pause();
  }
  document.addEventListener("visibilitychange", pace);
  pace();

  // The page's language's film where another installer brought one (lang/<locale>/films/), else the first's.
  const own = video(`lang/${pageLocale()}/films/start.mp4`);
  void fetch(own, { method: "HEAD" })
    .then((r) => (r.ok ? own : video("films/start.mp4")))
    .catch(() => video("films/start.mp4"))
    .then((url) => {
      if (over) return;
      v.src = url;
      pace();
    });

  return {
    done,
    freeze(on) {
      frozen = on;
      pace();
    },
    paint(g, w, h) {
      g.fillStyle = "#000";
      g.fillRect(0, 0, w, h);
      if (over || !v.videoWidth) return;
      const k = Math.min(w / v.videoWidth, h / v.videoHeight);
      const dw = v.videoWidth * k;
      const dh = v.videoHeight * k;
      g.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
    },
    stop: end,
  };
}
