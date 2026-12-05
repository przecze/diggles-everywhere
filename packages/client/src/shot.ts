// What's on screen, without a renderer of its own to ask: the page's picture (the game's view draws its
// part, GameView.capture; the page's own panels over it are drawn here from the DOM), its named things
// (the game's GameView.elements and the page's buttons and panels) and the whole tree of them. Feedback
// notes, pointing, the agent API, the UI catalog and the layout previews all use these.
import type { ScreenElement } from "@app/kit";
import { nowMenu, nowPlaying } from "./game.ts";

/** What the page's own things are called in notes: "kind: name". */
function labelOf(el: HTMLElement): string | null {
  if (el.dataset.label) return el.dataset.label;
  const name = (el.getAttribute("aria-label") || el.title || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (el.id === "fbToggle") return "button: Feedback";
  if (el.id === "menuToggle") return "button: Menu (☰)";
  if (el.matches("button, a.item, [role=button]")) return name ? `button: ${name}` : null;
  if (el.matches(".townPanel, .replies, .advMessage, #toolbar, #fbForm")) {
    const head = el.querySelector(".head b, .head span, h3, h2")?.textContent?.trim();
    return `panel: ${head || el.id || el.className.split(" ")[0]}`;
  }
  if (el.matches("input, textarea, select")) return `field: ${(el as HTMLInputElement).placeholder || name || el.id}`;
  return null;
}

const visible = (el: HTMLElement) => {
  if (el.closest("[hidden]")) return false;
  const st = getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
};

/** The page's own named things over the game (outside the game's view). */
function pageOwn(): HTMLElement[] {
  const view = nowPlaying()?.host;
  return [...document.querySelectorAll<HTMLElement>("button, a.item, input, textarea, select, .townPanel, .replies, .advMessage, #toolbar, #fbForm, [data-label]")].filter(
    (el) => !(view && view.contains(el)) && !el.closest("#fbPick") && visible(el),
  );
}

/** The named things on screen as fractions of the window: the game's, then the page's own. */
export function pageElements(limit = 120): ScreenElement[] {
  const W = innerWidth;
  const H = innerHeight;
  const out: ScreenElement[] = [];
  const p = nowPlaying();
  if (p) {
    const r = p.host.getBoundingClientRect();
    try {
      for (const e of p.view.elements()) out.push({ ...e, id: `g:${e.id}`, x: (r.left + e.x * r.width) / W, y: (r.top + e.y * r.height) / H, w: (e.w * r.width) / W, h: (e.h * r.height) / H });
    } catch {
      // the view failed: the page's own things still
    }
  }
  for (const el of pageOwn()) {
    const label = labelOf(el);
    if (!label) continue;
    const r = el.getBoundingClientRect();
    const x0 = Math.max(0, r.left);
    const y0 = Math.max(0, r.top);
    out.push({ id: `p${out.length + 1}`, label, x: x0 / W, y: y0 / H, w: (Math.min(W, r.right) - x0) / W, h: (Math.min(H, r.bottom) - y0) / H });
    if (out.length >= limit) break;
  }
  return out;
}

// ---- the picture ---------------------------------------------------------------------------------

/** Draws one element of ours roughly as it looks: its background, border and own text. */
function paintBox(g: CanvasRenderingContext2D, el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const st = getComputedStyle(el);
  if (st.backgroundColor && st.backgroundColor !== "rgba(0, 0, 0, 0)" && st.backgroundColor !== "transparent") {
    g.fillStyle = st.backgroundColor;
    g.fillRect(r.left, r.top, r.width, r.height);
  }
  const bw = parseFloat(st.borderTopWidth) || 0;
  if (bw && st.borderTopStyle !== "none") {
    g.strokeStyle = st.borderTopColor;
    g.lineWidth = bw;
    g.strokeRect(r.left + bw / 2, r.top + bw / 2, r.width - bw, r.height - bw);
  }
  // A glyph button shows its glyph.
  const glyph = el.dataset.glyph && el.classList.contains("ico") ? el.dataset.glyph : "";
  const own = glyph || [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join("").trim();
  if (own) {
    g.fillStyle = st.color;
    g.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    g.textBaseline = "middle";
    const centred = el.matches("button") || st.textAlign === "center";
    g.textAlign = centred ? "center" : "left";
    g.fillText(own, centred ? r.left + r.width / 2 : r.left + (parseFloat(st.paddingLeft) || 0), r.top + Math.min(r.height / 2, parseFloat(st.lineHeight) / 2 || 10), r.width);
  }
}

/**
 * The window as a picture: the game's view where it is (its own capture), and the page's own panels and
 * buttons on the stage, drawn from the DOM (a fair likeness, not a browser screenshot). The windows over the
 * stage: feedback/shot.ts withOverlays.
 */
export function pageShot(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = innerWidth;
  c.height = innerHeight;
  const g = c.getContext("2d")!;
  g.fillStyle = getComputedStyle(document.body).backgroundColor || "#000";
  g.fillRect(0, 0, c.width, c.height);
  const p = nowPlaying();
  if (p) {
    try {
      const r = p.host.getBoundingClientRect();
      g.drawImage(p.view.capture(), r.left, r.top, r.width, r.height);
    } catch {
      // no picture of the game: the page's own things still
    }
  }
  // The game's own start screen behind the main menu (kit MenuView.capture).
  const menu = nowMenu();
  if (!p && menu?.capture) {
    try {
      g.drawImage(menu.capture(), 0, 0, c.width, c.height);
    } catch {
      // no picture of it: the page's own things still
    }
  }
  const view = p?.host;
  // The page's own things on the stage (in document order, so what's on top is drawn last); the windows over
  // it (☰, chat, My notes, message boxes) are painted by feedback/menuShot.ts, their private words blanked.
  for (const el of document.getElementById("stage")?.querySelectorAll<HTMLElement>("*") ?? []) {
    if ((view && view.contains(el)) || el.closest("#fbPick, script, style") || (menu?.capture && el.closest("[data-el=mainMenu]"))) continue;
    if (el.matches("canvas")) continue;
    if (!visible(el)) continue;
    paintBox(g, el);
  }
  return c;
}

// ---- the tree --------------------------------------------------------------------------------------
export interface UiNode {
  kind: string;
  label?: string;
  text?: string;
  /** CSS pixels of the window: x, y, width, height. */
  box: [number, number, number, number];
  tap?: true;
  children?: UiNode[];
}

/** The page as a tree of what's visible, with each thing's place and the game's named things under its view; at most `limit` nodes. */
export function uiTree(limit = 4000): UiNode {
  let count = 0;
  const view = nowPlaying();
  const visit = (el: HTMLElement): UiNode | null => {
    if (count >= limit || !visible(el) || el.matches("script, style")) return null;
    count++;
    const r = el.getBoundingClientRect();
    const node: UiNode = { kind: el.tagName.toLowerCase() + (el.id ? `#${el.id}` : ""), box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
    const label = labelOf(el);
    if (label) node.label = label;
    const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join("").trim();
    if (own) node.text = own.slice(0, 200);
    if (el.matches("button, a, input, textarea, select, [role=button]")) node.tap = true;
    let kids: UiNode[];
    if (view && el === view.host) {
      // The game's view: its own named things (its DOM is its own business).
      const vr = view.host.getBoundingClientRect();
      kids = view.view.elements().map((e) => ({ kind: "game", label: e.label, box: [Math.round(vr.left + e.x * vr.width), Math.round(vr.top + e.y * vr.height), Math.round(e.w * vr.width), Math.round(e.h * vr.height)] as UiNode["box"] }));
    } else kids = [...el.children].map((ch) => visit(ch as HTMLElement)).filter((n): n is UiNode => !!n);
    if (kids.length) node.children = kids;
    return node;
  };
  return visit(document.body) ?? { kind: "body", box: [0, 0, 0, 0] };
}
