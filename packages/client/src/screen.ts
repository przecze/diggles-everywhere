// How the page is laid out: which layout (desktop, a phone held sideways, a phone held upright, a tablet),
// one-handed play, and the room the page's own buttons and the phone's bars take (the safe area the game's
// view keeps clear). The rules behind it are in docs/layouts.md; the short of it:
// - never force an orientation: the layout follows how the device is held (tablets type sideways);
// - a phone held sideways keeps its right-hand 72 px clear (Android's navigation bar);
// - one thumb does everything in the phone layouts: no two-finger gesture is needed;
// - Feedback and ☰ are the page's only own controls, the round twins at the top corners.
// The body gets classes for the CSS (layout-phone, touch, oneHandRight...); the game's view reads
// currentLayout() through ViewContext.layout() and is told by relayout().
import { padWanted } from "./pad/device.ts";
import type { Layout } from "@app/kit";
import { settings, onSettings } from "./settings.ts";
import { inDemo } from "./demo.ts";

type Kind = Layout["kind"];

/** A layout the page is shown as, though the device is another (Layouts…, the catalog, the probes): the stage's size. */
const FRAME: Record<Kind, [number, number] | null> = { desktop: null, phone: [844, 390], upright: [390, 844], tablet: [1024, 768] };

const params = new URLSearchParams(location.search);

/** A touch screen (or ?touch=1 / ?touch=0, then the setting). */
export function touchWanted(): boolean {
  // (A welcome card's demo is laid out as each layout in turn by the setting, over the address's own: chrome/settingsWindow.ts.)
  if (inDemo && settings().touchLayout !== "auto") return settings().touchLayout === "on";
  const q = params.get("touch");
  if (q === "1" || q === "0") return q === "1";
  const s = settings().touchLayout;
  // (A console's browser is played with its controller: the desktop layout, whatever its pointer says.)
  if (s === "auto" && padWanted()) return false;
  return s === "auto" ? matchMedia("(pointer: coarse)").matches : s === "on";
}

/** The window's shape as last read, and its width then (while typing only a new width counts). */
let held = { upright: false, w: 0 };

/**
 * How the device is held: the window's own shape, read once per frame (docs/rotation.md: the screen's orientation
 * arrives apart from the new size when a phone turns, and the two disagreed). The keyboard coming up for a note makes
 * the window wider than tall without the phone turning: a turn changes the width too, so while typing only a new
 * width counts.
 */
function readHeld(): boolean {
  const w = document.documentElement.clientWidth || innerWidth;
  const h = document.documentElement.clientHeight || innerHeight;
  const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea, [contenteditable]");
  if (!(typing && w === held.w && held.w)) held = { upright: h > w, w };
  else held.w = w;
  return held.upright;
}

/** The phone held upright: the window's shape (the one reading the layout was made from). */
export function heldUpright(): boolean {
  return held.w ? held.upright : readHeld();
}

const TURN_KEY = "app.turned";
/**
 * ☰ → Rotate's quarter turn of the page: the way the phone was held at the tap ("up" / "side"), or null. For this
 * tab (a reload keeps it, a new visit starts as the phone is held), and only while the phone is held that way: turned
 * for real, the screen turns by itself and the page's turn is dropped. Never a screen lock.
 */
let turnedAt: "up" | "side" | null = (() => {
  try {
    const t = sessionStorage.getItem(TURN_KEY);
    return t === "up" || t === "side" ? t : null;
  } catch {
    return null;
  }
})();
function keepTurn(t: "up" | "side" | null) {
  turnedAt = t;
  try {
    if (t) sessionStorage.setItem(TURN_KEY, t);
    else sessionStorage.removeItem(TURN_KEY);
  } catch {
    // for this page only
  }
}
/** The page turned now (☰ → Rotate, and the phone still held as it was then). */
export const pageTurned = () => turnedAt !== null && turnedAt === (heldUpright() ? "up" : "side");
/** ☰ → Rotate: the page turned a quarter, or back (laid out again in place). */
export function toggleTurn(on = !pageTurned()) {
  keepTurn(on ? (heldUpright() ? "up" : "side") : null);
  relayout(true);
}

/** The turn now: 90 (held upright, the page drawn sideways), -90 (held sideways, the page upright) or 0. */
function turnNow(): 0 | 90 | -90 {
  if (turnedAt && turnedAt !== (heldUpright() ? "up" : "side")) keepTurn(null);
  if (!turnedAt || !touchWanted() || document.body?.classList.contains("noteOpen")) return 0;
  return heldUpright() ? 90 : -90;
}
/** The page's own shape: the window's, swapped when turned. */
const pageUpright = () => (turnNow() ? !heldUpright() : heldUpright());
/** The page's turn now (☰ → Rotate): 90 (the game sideways on an upright screen), -90 (upright on a sideways one) or 0. */
export const pageTurn = (): 0 | 90 | -90 => turnNow();

/**
 * The page's own size and an element's box in it, in CSS pixels turned with the page (☰ → Rotate): what an element
 * with `position: fixed` inside the turned body is placed by (its left and top run along the page, not the screen).
 * Unturned, the window's own. Every layout that keeps clear of a page element reads it through these (never
 * `getBoundingClientRect()` alone, which is right only unturned).
 */
export function pageSize(): { w: number; h: number } {
  const w = document.documentElement.clientWidth || innerWidth;
  const h = document.documentElement.clientHeight || innerHeight;
  return turnNow() ? { w: h, h: w } : { w, h };
}
export function pageRect(el: Element): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const r = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth || innerWidth;
  const vh = document.documentElement.clientHeight || innerHeight;
  const turn = turnNow();
  // body.sideways: translateX(100vw) rotate(90deg); body.turnedUp: translateY(100vh) rotate(-90deg) (style.css).
  const at = (x: number, y: number) => (turn === 90 ? [y, vw - x] : turn === -90 ? [vh - y, x] : [x, y]);
  const [ax, ay] = at(r.left, r.top);
  const [bx, by] = at(r.right, r.bottom);
  const left = Math.min(ax, bx), top = Math.min(ay, by), width = Math.abs(bx - ax), height = Math.abs(by - ay);
  return { left, top, right: left + width, bottom: top + height, width, height };
}

/** A finger's least target on a touch screen, in CSS pixels: every layout sizes its targets by it. */
export const FINGER_CSS = 46;

/** A phone-sized screen (its short side under 600 CSS px). */
export function phoneSized(): boolean {
  const short = matchMedia("(pointer: coarse)").matches && screen.width ? Math.min(screen.width, screen.height) : Math.min(innerWidth, innerHeight);
  return short < 600;
}

/** The layout the device suggests. */
function detected(): Kind {
  if (!touchWanted()) return "desktop";
  if (!phoneSized()) return "tablet";
  return pageUpright() ? "upright" : "phone";
}

/** The screen's own cut-out at the top (env(safe-area-inset-top)), in CSS pixels; ?cut= sets it for a probe. */
function cutTop(): number {
  const q = Number(params.get("cut"));
  if (q > 0) return q;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
  document.body.append(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return Math.round(h);
}

const isAndroid = /Android/i.test(navigator.userAgent);

/** The layout in use: ?layout=, then the page's override (Layouts…), then the device. */
export function currentLayout(): Layout {
  const q = params.get("layout") as Kind | null;
  const kind: Kind = q && q in FRAME ? q : settings().layout !== "auto" ? (settings().layout as Kind) : detected();
  const touch = kind !== "desktop";
  const hand = touch && kind !== "tablet" && settings().oneHand !== "off" ? (settings().oneHand as "left" | "right") : null;
  // The round twins take the top 52 px on touch layouts; on a desktop they sit in the page bar above the stage.
  const top = touch ? 52 : 0;
  // A phone held sideways: Android's navigation bar can sit over the right-hand 72 px (an iPhone's safe area covers its own).
  const right = kind === "phone" && (isAndroid || q === "phone" || settings().layout === "phone") ? 72 : 0;
  return { kind, hand, safe: { top, right, bottom: 0, left: 0 }, cutTop: touch ? cutTop() : 0, touch };
}

const listeners = new Set<() => void>();
/** Calls `fn` after every layout change; returns what stops it. */
export function onLayout(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let stage: HTMLElement | null = null;
let last = "";

/** Lays the page out again (after a setting, a rotation, a resize); listeners hear it when something changed. */
export function relayout(force = false) {
  readHeld();
  const turn = probe ? 0 : turnNow();
  const L = currentLayout();
  const b = document.body.classList;
  // ☰ → Rotate (style.css turns the page), and what the CSS reads instead of `@media (orientation)`: the page's own
  // shape, a short one (a phone sideways), a touch screen (docs/rotation.md).
  const up = probe ? L.kind === "upright" : turn ? !heldUpright() : heldUpright();
  b.toggle("sideways", turn === 90);
  b.toggle("turnedUp", turn === -90);
  b.toggle("pageUp", up);
  b.toggle("pageLand", !up);
  b.toggle("coarse", matchMedia("(pointer: coarse)").matches);
  const short = Math.min(innerWidth, innerHeight);
  b.toggle("pageShort", !up && short <= 500);
  b.toggle("pageLow", !up && short <= 560);
  for (const k of Object.keys(FRAME)) b.toggle(`layout-${k}`, L.kind === k);
  b.toggle("touch", L.touch);
  b.toggle("portrait", L.kind === "upright");
  b.toggle("oneHandLeft", L.hand === "left");
  b.toggle("oneHandRight", L.hand === "right");
  // Shown as another device than this one: the stage is that device's size (scaled down to fit).
  const frame = !probe && L.kind !== detected() ? FRAME[L.kind] : null;
  b.toggle("framedLayout", !!frame);
  if (stage) {
    if (frame) {
      const room = { w: innerWidth - 16, h: innerHeight - 60 };
      const scale = Math.min(1, room.w / frame[0], room.h / frame[1]);
      Object.assign(stage.style, { flex: "none", width: `${frame[0]}px`, height: `${frame[1]}px`, transform: scale < 1 ? `scale(${scale})` : "", transformOrigin: "top center", margin: "0 auto" });
    } else Object.assign(stage.style, { flex: "", width: "", height: "", transform: "", transformOrigin: "", margin: "" });
  }
  const key = JSON.stringify([L, innerWidth, innerHeight, turn]);
  if (key === last && !force) return;
  last = key;
  for (const fn of [...listeners]) fn();
}

/**
 * The page never taller than what is seen. An installed app (display: fullscreen) reloaded on Android can come back
 * with `100dvh` still the full screen's while the system's bars are showing, and no resize follows: the bottom of the
 * page lay under the bar (2026-11-11: "bottom of the HUD cut off after a reload", in the installed app). When the
 * page is a system bar's worth taller than the visual viewport (not zoomed, nobody typing: a keyboard is no bar), its
 * height is pinned to what is seen until the two agree again.
 */
function fitSeen() {
  const vv = visualViewport;
  const root = document.documentElement;
  if (!vv) return;
  const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea, [contenteditable]");
  const pinned = root.style.getPropertyValue("--seen-h");
  root.style.removeProperty("--seen-h");
  // (The root is `100dvh` tall: its box is the unit's value, which is what lags; its clientHeight is the window's.)
  const over = Math.max(root.clientHeight, root.getBoundingClientRect().height) - vv.height;
  if (!typing && Math.abs(vv.scale - 1) < 0.01 && over > 1 && over < 160) root.style.setProperty("--seen-h", `${Math.floor(vv.height)}px`);
  if (root.style.getPropertyValue("--seen-h") !== pinned) relayout(true);
}

/** Watches the window: rotations, resizes and settings lay the page out again. */
export function setupScreen(el: HTMLElement) {
  stage = el;
  // Every sign of a new shape lays out once, on the next frame, from one reading of the window (a turn sends several:
  // the orientation, then the size, a ResizeObserver; in any order, a frame or more apart).
  let queued = 0;
  const later = () => void (queued ||= requestAnimationFrame(() => ((queued = 0), relayout())));
  addEventListener("resize", later);
  new ResizeObserver(later).observe(el);
  // Some phones report the turned window's size only a moment after the turn: read it again then.
  const again = () => (later(), [150, 500].forEach((ms) => setTimeout(later, ms)));
  addEventListener("orientationchange", again);
  screen.orientation?.addEventListener?.("change", again);
  visualViewport?.addEventListener("resize", later);
  const seen = () => [0, 150, 500, 1500, 4000].forEach((ms) => setTimeout(fitSeen, ms));
  addEventListener("pageshow", seen);
  addEventListener("resize", () => setTimeout(fitSeen, 0));
  visualViewport?.addEventListener("resize", () => setTimeout(fitSeen, 0));
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && seen());
  seen();
  onSettings(() => relayout());
  // (The probes and the feedback note read the model as it is.)
  Object.assign(window, { __layout: () => ({ ...currentLayout(), upright: heldUpright(), turned: pageTurned() }), __turnScreen: () => toggleTurn() });
  relayout(true);
}

/**
 * A layout drawn without being on such a device (the catalog's mounted views, laid out by their settings patch): the
 * page isn't framed or turned meanwhile.
 */
export interface LayoutProbe {
  touch: boolean;
  upright: boolean;
  w?: number;
  h?: number;
}
let probe: LayoutProbe | null = null;
export function setLayoutProbe(p: LayoutProbe | null) {
  probe = p;
  relayout(true);
}

/** The layout in words, for notes and usage counts. */
export const layoutName = () => {
  const L = currentLayout();
  return L.hand ? `${L.kind}-${L.hand}` : L.kind;
};

/**
 * The current screen as each of these layouts would show it, captured one by one (the game's view draws it,
 * GameView.capture), then laid out as before. Layouts… and the UI catalog use it.
 */
export async function previewLayouts(items: { layout: Kind; oneHand: "off" | "left" | "right" }[], capture: () => HTMLCanvasElement | null, each: (i: number, c: HTMLCanvasElement) => void) {
  const s = settings();
  const before = { layout: s.layout, oneHand: s.oneHand };
  const { setSetting } = await import("./settings.ts");
  try {
    for (const [i, it] of items.entries()) {
      setSetting("layout", it.layout, false);
      setSetting("oneHand", it.oneHand, false);
      relayout(true);
      // The view lays itself out on the next frames (a ResizeObserver, then its drawing).
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 30))));
      const c = capture();
      if (c) each(i, c);
    }
  } finally {
    setSetting("layout", before.layout, false);
    setSetting("oneHand", before.oneHand, false);
    relayout(true);
  }
}
