// The original's menu windows: Dwarfs, Techtree, Production, Pedigree, Questlog (the manual's menu, en-08; F3..F7).
// Each is a page the original writes with its `layout print` / `textwin print` markup (Scripts/text/doc/<locale>/
// info_gnomes.tcl, info_prods.tcl, info_stammbaum.tcl, diary_15.tcl, tt_<class>.tcl; misc/onlinehelputils.tcl): the
// pages here are those scripts ported line by line, printing the same markup, and `Markup` below draws it.
import { BUILDINGS, INV, TICKS_PER_S, fightParts } from "../jungle/data.ts";
import type { BuildingKind, FightPart } from "../jungle/data.ts";
import type { Command, Gnome, State } from "../jungle/state.ts";
import { ageOf, working } from "../jungle/state.ts";
import { DOC_ACT, DOC_LINK } from "./story.ts";

/** The menu's windows, and a text window a script opens (`text`: the multiplayer modes' Start, Win and Lose pages). */
export type DocPage = "gnomes" | "techtree" | "prods" | "pedigree" | "questlog" | "help" | "text";
export const DOC_PAGES: DocPage[] = ["gnomes", "techtree", "prods", "pedigree", "questlog", "help"];
type GnomeMode = "standard" | "production" | "fight" | "inventory" | "family";

export interface DocHost {
  tr(text: string, ...args: unknown[]): string;
  state(): State | null;
  seat(): number;
  /** The gnome selected (the pedigree's), or null. */
  selected(): number | null;
  /** centerandselect: the view to it, it alone selected. */
  pick(kind: "gnome" | "building" | "box", id: number): void;
  /** One of the original's pictures (gui/<path>.png) as a URL. */
  gui(path: string): Promise<string | null>;
  /** A class's icon (its gui path). */
  icon(kind: string): string;
  name(kind: string): string;
  quest(id: string): Promise<{ title: string; text: string } | null>;
  /** A help page's prints (story.ts loadDocPage). */
  page(name: string): Promise<string[] | null>;
  /** A text window's prints (story.ts loadTextWin: Scripts/text/multiplayer/<name>_<locale>.tcl). */
  text(name: string): Promise<string[] | null>;
  /** The installer's own word in the interface's language (data/messages.txt), else null. */
  lmsg(key: string): string | null;
  send(c: Command): void;
  /** The window has changed its kind (the tree's wide one, a page's): place it again. */
  placed(): void;
  /** Lines of help under the quest log (an addition: EXTRAS controlsHelp), none when off. */
  help(): { title: string; lines: string[] } | null;
}

/** The questlog's layout codes (onlinehelputils.tcl's styles): the page, the heading and the gap under it, an
 * entry's title and text, the line for no quests. */
const QUESTLOG_STYLE = {
  page: "/(ml15,mr15,ls0,hp3)",
  heading: "/(ac)/(fn2)",
  gap: "/p/p",
  title: "/(al)/(fn1)",
  text: "/(al)/(fn0)/p",
  none: "/(ac)/(fn0)/p/p",
};

/**
 * The window's markup, as the pages print it (the codes these pages use; sizes in the original's pixels, scaled by
 * `--dk`): `/p` ends a line; `/(ac)` `/(al)` `/(ab)` centre, left, justified; `/(fn0..4)` the small, the text's, the
 * headline's (2 and 3 the same `big`) and the huge font; `/(taN)` on to N across the line, `/(tbN)` to N per cent of
 * it; `/(lsN)` more room between lines; `/(mlN,mrN)` the margins; `/(boN)` shifts what follows up or down; `/(tx...)`
 * words as they are; `/(ii...)` a picture in the line, `/(il...)` / `/(ir...)` one the text runs round on its left /
 * right, `/(isN)` the room beside it; `/(cc...)` one
 * of the engine's own controls (a bar, a name to edit). Links are ours: `link()` wraps words in a code this draws as
 * the original's `layout autoxlink`.
 */
class Markup {
  readonly el = document.createElement("div");
  private line: HTMLElement | null = null;
  private at: HTMLElement | null = null;
  private align = "left";
  private font = 1;
  private ls = 0;
  private bo = 0;
  private is = 4;
  private links: (() => void)[] = [];
  private linkEl: HTMLElement | null = null;
  private host: DocHost;
  private controls: (name: string, args: string[]) => HTMLElement | null;

  constructor(host: DocHost, controls: (name: string, args: string[]) => HTMLElement | null) {
    this.host = host;
    this.controls = controls;
    this.el.className = "docBody";
  }

  /** Words that do `act` when pressed (layout autoxlink / autolink). */
  link(text: string, act: () => void): string {
    this.links.push(act);
    return `/(lk${this.links.length - 1})${text}/(lk)`;
  }

  private newLine(): HTMLElement {
    const l = document.createElement("div");
    l.className = `dl f${this.font}`;
    l.style.textAlign = this.align;
    if (this.ls) l.style.marginBottom = `calc(${this.ls}px * var(--dk))`;
    this.el.append(l);
    this.line = l;
    this.at = null;
    return l;
  }

  private target(): HTMLElement {
    const l = this.line ?? this.newLine();
    const base = this.at ?? l;
    if (!this.linkEl) return base;
    if (this.linkEl.parentElement !== base) base.append(this.linkEl);
    return this.linkEl;
  }

  private text(t: string) {
    if (!t) return;
    const l = this.line ?? this.newLine();
    const span = document.createElement("span");
    span.className = `f${this.font}`;
    span.textContent = t;
    if (this.bo) span.style.cssText = `position:relative;top:calc(${this.bo}px * var(--dk))`;
    void l;
    this.target().append(span);
  }

  private image(path: string, float: false | "left" | "right") {
    // `data/gui/icons/X.tga`, `/gui/docpix/X.tga`, `/texture/classicons/X.tga`: ours are gui/<...>.png.
    const m = /(?:gui|texture)\/(.+?)\.tga$/i.exec(path.replace(/^data/, ""));
    if (!m) return;
    // (A class's icon is ours, standing in for the original's texture/classicons, whose own size we lack: the pages lay
    // them about 30 apart, so they keep that size.)
    const standIn = /classicons\//i.test(m[1]);
    const key = standIn ? this.host.icon(m[1].replace(/^classicons\//i, "")) : m[1];
    const im = new Image();
    im.className = float ? `dfloat${float === "right" ? " r" : ""}` : standIn ? "dimg" : "dimg own";
    im.alt = "";
    if (float) im.style[float === "right" ? "marginLeft" : "marginRight"] = `calc(${this.is}px * var(--dk) + 6px)`;
    if (this.bo && !float) im.style.cssText = `position:relative;top:calc(${this.bo}px * var(--dk))`;
    // A picture in the line at its own size, as the layouter takes it like a word (the engine): the status icons'
    // 16, the menu logo's 400 x 141, a mode's 200 x 168. (Until 2026-12-04 every one was drawn 30 high.) A line of tab
    // stops holds its cells apart from its height, so it is made as tall as its tallest picture.
    if (!float && !standIn)
      im.addEventListener(
        "load",
        () => {
          im.style.width = `calc(${im.naturalWidth}px * var(--dk))`;
          const line = im.closest<HTMLElement>(".dl.tabs");
          if (!line) return;
          const h = Math.max(Number(line.dataset.pictureH ?? 0), im.naturalHeight);
          line.dataset.pictureH = String(h);
          line.style.minHeight = `calc(${h}px * var(--dk) + 4px)`;
        },
        { once: true },
      );
    void this.host.gui(key).then((u) => (u ? (im.src = u) : im.remove()));
    if (float) (this.line ?? this.newLine()).before(im);
    else this.target().append(im);
  }

  print(s: string) {
    let i = 0;
    while (i < s.length) {
      const p = s.indexOf("/", i);
      if (p < 0) {
        this.text(s.slice(i));
        break;
      }
      this.text(s.slice(i, p));
      if (s[p + 1] === "p") {
        // An empty line keeps its height.
        const l = this.line ?? this.newLine();
        if (!l.childNodes.length) l.append(document.createElement("br"));
        this.line = null;
        this.at = null;
        i = p + 2;
        continue;
      }
      if (s[p + 1] !== "(") {
        this.text("/");
        i = p + 1;
        continue;
      }
      // The code's end: its own closing bracket (a link's words may hold brackets).
      let e = p + 2;
      for (let depth = 1; e < s.length; e++) {
        if (s[e] === "(") depth++;
        else if (s[e] === ")" && --depth === 0) break;
      }
      const body = s.slice(p + 2, e);
      i = e + 1;
      const two = body.slice(0, 2);
      // (Words as they are: blanks alone are room kept, as `/(tx   )` between two links.)
      if (two === "tx") this.text(/^\s*$/.test(body.slice(2)) ? body.slice(2).replace(/ /g, "\u00a0").replace(/\u00a0$/, " ") : body.slice(2));
      else if (two === "ii") this.image(body.slice(2), false);
      else if (two === "il") this.image(body.slice(2), "left");
      else if (two === "ir") this.image(body.slice(2), "right");
      else if (two === "cc") {
        const [name, ...args] = body.slice(2).split(/\s+/);
        const c = this.controls(name, args);
        if (c) this.target().append(c);
      } else if (two === "lk") {
        if (body.length === 2) this.linkEl = null;
        else {
          const act = this.links[Number(body.slice(2))];
          const a = document.createElement("span");
          a.className = "dlink";
          a.addEventListener("click", (ev) => (ev.stopPropagation(), act?.()));
          this.linkEl = a;
        }
      } else for (const code of body.split(",")) this.style(code.trim());
    }
  }

  private style(code: string) {
    const k = code.slice(0, 2);
    const n = Number(code.slice(2));
    if (k === "ac") this.align = "center";
    else if (k === "al") this.align = "left";
    else if (k === "ar") this.align = "right";
    else if (k === "ab") this.align = "justify";
    else if (k === "fn") this.font = Math.max(0, Math.min(4, n || 0));
    else if (k === "ls") this.ls = n || 0;
    else if (k === "bo") this.bo = n || 0;
    else if (k === "is") this.is = n || 0;
    else if (k === "ml") this.el.style.paddingLeft = `calc(${n || 0}px * var(--dk))`;
    else if (k === "mr") this.el.style.paddingRight = `calc(${n || 0}px * var(--dk))`;
    else if (k === "ta" || k === "tb") {
      const l = this.line ?? this.newLine();
      l.classList.add("tabs");
      const cell = document.createElement("span");
      cell.className = "dtab";
      cell.style.left = k === "ta" ? `calc(${n || 0}px * var(--dk))` : `${n || 0}%`;
      l.append(cell);
      this.at = cell;
      return;
    }
    if (k === "ac" || k === "al" || k === "ar" || k === "ab") {
      if (this.line && !this.line.childNodes.length) this.line.style.textAlign = this.align;
    } else if (k === "fn" && this.line && !this.line.childNodes.length) this.line.className = `dl f${this.font}`;
  }
}

export const DOC_CSS = `
/* The engine's page window (docs/engine-re.md "The in-game menu windows"): no frame, black at alpha 210 of 255, a deco
   line along the top and one down the left (each ending in its _ausl piece), the cross at (width - 60, 5), white text,
   scroll bars without arrows. */
.dg .doc{position:absolute;z-index:8;background:rgba(0,0,0,.824);display:flex;flex-direction:column;--dk:1;touch-action:pan-x pan-y;user-select:none;color:#fff;overflow:hidden}
.dg .doc .docDeco{position:absolute;pointer-events:none;background-repeat:repeat;opacity:.9}
.dg .doc .docDeco.t{left:0;right:256px;top:5px;height:32px;background-repeat:repeat-x}
.dg .doc .docDeco.te{right:0;top:5px;width:256px;height:32px;background-repeat:no-repeat}
.dg .doc .docDeco.l{left:5px;top:0;bottom:256px;width:32px;background-repeat:repeat-y}
.dg .doc .docDeco.le{left:5px;bottom:0;width:32px;height:256px;background-repeat:no-repeat}
.dg .doc .docScroll{overflow:auto;padding:12px 10px 15px 24px;flex:1;min-height:0;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;position:relative;scrollbar-width:thin;scrollbar-color:#8a8a8a transparent}
.dg .doc .docX{position:absolute;right:calc(10px * var(--dk));top:5px;width:calc(50px * var(--dk));height:calc(50px * var(--dk));min-width:40px;min-height:40px;padding:0;background:none;border:none;box-shadow:none;z-index:2}
.dg .doc .docX img{width:100%;height:100%;object-fit:contain}
.dg .doc .docBody{color:#fff;min-width:min-content}
.dg .doc .dl{position:relative;line-height:1.3;min-height:1.3em}
.dg .doc .dl.tabs{white-space:nowrap;min-height:calc(1.3em + 4px)}
.dg .doc .dl.tabs.tall{min-height:calc(34px * var(--dk) + 4px)}
.dg .doc .dtab{position:absolute;top:0;white-space:nowrap}
.dg .doc .dl.tabs .f1{font-size:min(var(--f1),calc(15px * var(--dk) + 2px))}
.dg .doc.phone .dl{text-align-last:auto}
.dg .doc.phone .dl[style*="justify"]{text-align:left !important}
.dg .doc.phone .docBody>.dl:first-child{min-height:42px;padding:0 44px}
/* A phone's page is too narrow for a tabbed line beside a picture (the Pedigree's "Mother:" ran into the name): it goes
   under the picture. */
.dg .doc.phone .dl.tabs{clear:left}
.dg .doc .f0{font:var(--f0) Verdana,Geneva,"DejaVu Sans",sans-serif}
.dg .doc .f1{font:var(--f1) Verdana,Geneva,"DejaVu Sans",sans-serif}
.dg .doc .f2,.dg .doc .f3{font-size:var(--f2)}
.dg .doc .f4{font-size:var(--f4)}
.dg .doc .dlink{color:#fff;cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.dg .doc .dlink:hover{color:#ffff37}
.dg .doc .dlink img{outline:1px solid #fff}
.dg .doc .dlink:hover img{outline-color:#ff0}
.dg .doc .dtree,.dg .doc .dtree ul{list-style:none;margin:0;padding:0}
.dg .doc .dtree{margin:10px 0 0 6px}
.dg .doc .dtree ul{margin-left:19px;border-left:1px solid rgb(100,100,100)}
.dg .doc .dtree li{position:relative;padding:3px 0 3px 22px}
.dg .doc .dtree ul>li::before{content:"";position:absolute;left:0;top:22px;width:18px;border-top:1px solid rgb(100,100,100)}
.dg .doc .dtree ul>li:last-child::after{content:"";position:absolute;left:-1px;top:23px;bottom:0;width:1px;background:#000}
.dg .doc .tnode{display:inline-flex;align-items:center;gap:8px;min-height:38px}
.dg .doc .tnode img{width:36px;height:36px;object-fit:contain;outline:none}
.dg .doc .tnode.off{opacity:.45}
.dg .doc .dimg{height:calc(30px * var(--dk));width:auto;vertical-align:middle;image-rendering:auto}
.dg .doc .dimg.own{height:auto;max-width:100%}
.dg .doc .dfloat{float:left;max-width:42%;height:auto;margin-bottom:6px}
.dg .doc .dfloat.r{float:right}
/* ccHealthbar / ccAttribbar: 50 x 12, a grey (100,100,100) border, the rest black, the number in white. */
.dg .doc .dbar{display:inline-block;box-sizing:border-box;width:calc(50px * var(--dk));height:12px;background:#000;border:1px solid rgb(100,100,100);position:relative;overflow:hidden;vertical-align:middle}
.dg .doc .dbar i{position:absolute;left:0;top:0;bottom:0}
.dg .doc .dbar b{position:absolute;right:2px;top:0;font:9px/10px Verdana,Geneva,"DejaVu Sans",sans-serif;color:#fff}
.dg .doc input.dname{box-sizing:border-box;width:calc(90px * var(--dk));height:18px;font:inherit;color:#fff;background:#000;border:1px solid rgb(100,100,100);padding:0 2px;user-select:text;-webkit-user-select:text}
.dg .doc .dslot{display:inline-block;width:calc(28px * var(--dk));height:calc(28px * var(--dk));border:1px solid rgb(100,100,100);vertical-align:middle}
`;

/** The window: one page at a time, redrawn when what it shows changes. */
export class DocWindow {
  readonly el = document.createElement("div");
  private scroll = document.createElement("div");
  private closeB = document.createElement("button");
  private host: DocHost;
  page: DocPage | null = null;
  private mode: GnomeMode = "standard";
  /** The tech tree's page now (a class). */
  private tt: string | null = null;
  /** The travel diary's page on show (Help). */
  private diary = "diary_1";
  /** The text window's page on show (a script's `textwin run`: Win_DM...). */
  private textName = "";
  private key = "";
  private onClose: () => void;

  constructor(host: DocHost, onClose: () => void) {
    this.host = host;
    this.onClose = onClose;
    this.el.className = "doc";
    this.el.dataset.el = "docWindow";
    this.el.style.display = "none";
    this.scroll.className = "docScroll";
    this.closeB.className = "docX";
    this.closeB.dataset.el = "docClose";
    this.closeB.title = host.tr("Close");
    this.closeB.setAttribute("aria-label", this.closeB.title);
    const x = new Image();
    x.alt = "";
    void host.gui("icons/xoverlay_Crossout").then((u) => (u ? (x.src = u) : (this.closeB.textContent = "×")));
    this.closeB.append(x);
    this.closeB.addEventListener("click", () => this.close());
    for (const [c, f] of [["t", "deco/deco_line_r_kachel"], ["te", "deco/deco_line_r_ausl"], ["l", "deco/deco_line_d_kachel"], ["le", "deco/deco_line_d_ausl"]]) {
      const i = document.createElement("i");
      i.className = `docDeco ${c}`;
      void host.gui(f).then((u) => u && (i.style.backgroundImage = `url(${u})`));
      this.el.append(i);
    }
    this.el.append(this.scroll, this.closeB);
    // Its own scrolling and presses stay its own (the map under it doesn't drag).
    for (const ev of ["pointerdown", "pointerup", "click", "wheel", "touchstart", "touchmove", "contextmenu", "dblclick"]) this.el.addEventListener(ev, (e) => e.stopPropagation());
  }

  open(page: DocPage) {
    if (page === "techtree" && this.page !== "techtree") this.tt = null;
    this.page = page;
    this.key = "";
    this.el.dataset.page = page;
    this.el.style.display = "";
    this.scroll.scrollTop = 0;
    this.render();
  }

  /** The tech tree at a class's page (an invention's newsticker line: z_work_common.tcl `textwin run tt_<class>.tcl`). */
  article(cls: string) {
    this.open("techtree");
    this.tt = cls;
    this.key = "";
    this.host.placed();
    this.render();
  }

  /**
   * A text window a script opens (GameObserver.tcl loadtextwin: `textwin run data/scripts/text/multiplayer/<name>_
   * [locale].tcl; textwin show`): the page in the window, whatever was on show there.
   */
  text(name: string) {
    this.textName = name;
    this.open("text");
    this.host.placed();
  }

  /** The quest log with a quest's entry at its top (a quest's newsticker line: story.tcl `textwin run diary_15.tcl`). */
  questAt(id: string) {
    this.open("questlog");
    const title = [...this.scroll.querySelectorAll<HTMLElement>("[data-quest]")].find((x) => x.dataset.quest === id);
    if (title) this.scroll.scrollTop = Math.max(0, title.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top + this.scroll.scrollTop - 4);
  }

  close() {
    if (!this.page) return;
    this.page = null;
    this.el.style.display = "none";
    this.onClose();
  }

  private lmsg(key: string, english: string): string {
    return this.host.lmsg(key) ?? this.host.tr(english);
  }

  /** Redraws the page when what it shows has changed (called with every state). */
  render() {
    const s = this.host.state();
    if (!this.page || !s) return;
    const key = this.signature(s);
    if (key === this.key) return;
    // A name being typed keeps its field.
    if (this.el.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && this.key) return;
    this.key = key;
    const m = new Markup(this.host, (name, args) => this.control(s, name, args));
    const keep = this.scroll.scrollTop;
    m.print("/(ml5,mr5)");
    if (this.page === "gnomes") this.gnomes(s, m);
    else if (this.page === "prods") this.prods(s, m);
    else if (this.page === "pedigree") this.pedigree(s, m);
    else if (this.page === "questlog") this.questlog(s, m);
    else if (this.page === "help") this.help(m);
    else if (this.page === "text") this.textwin(m);
    else if (this.tt) this.techtree(s, m, this.tt);
    else this.tree(s, m);
    this.scroll.replaceChildren(m.el);
    for (const l of m.el.querySelectorAll<HTMLElement>(".dl.tabs")) if (l.querySelector(".dimg:not(.own), .dslot")) l.classList.add("tall");
    this.scroll.scrollTop = keep;
  }

  private signature(s: State): string {
    const seat = this.host.seat();
    const mine = s.gnomes.filter((g) => g.owner === seat);
    if (this.page === "gnomes") {
      const q = (x: number) => Math.round(x * 25);
      return this.mode + mine.map((g) => [g.id, g.name, q(g.hp), q(g.nutrition), q(g.alertness), q(g.mood), g.auto, working(s, g), !!g.job, g.partner, g.pregnant ? 1 : 0, g.inv.map((h) => h.kind).join("+"), Object.values(g.xp).map((v) => Math.round(v * 50)).join("+"), this.age(s, g), this.host.selected() === g.id].join(",")).join(";") + mine.map((g) => g.prefer ?? 0).join();
    }
    if (this.page === "prods") return s.buildings.filter((b) => b.owner === seat).map((b) => [b.id, b.built, JSON.stringify(b.slots)].join(",")).join(";") + s.items.filter((i) => i.kind === "Kiste" && i.owner === seat).map((i) => i.id).join() + s.players[seat]?.known.join();
    if (this.page === "pedigree") return `p${this.host.selected()}` + mine.map((g) => [g.id, g.name, g.partner, g.baby ? 1 : 0].join(",")).join(";");
    if (this.page === "help") return `h${this.diary}`;
    if (this.page === "text") return `x${this.textName}`;
    if (this.page === "questlog") return s.story.quests.join() + "|" + (s.story.done ?? []).join();
    return `tt${this.tt}` + s.players[seat]?.known.join();
  }

  // ---- the engine's own controls ----------------------------------------------------------------------------

  /** ccHealthbar (dark red to green) and ccAttribbar (blue to green): filled to the value, its hundredths in white. */
  private bar(v: number, kind: "health" | "attrib", text?: string): HTMLElement {
    const b = document.createElement("span");
    b.className = "dbar";
    const t = Math.max(0, Math.min(1, v));
    const i = document.createElement("i");
    i.style.width = `${Math.round(t * 100)}%`;
    i.style.background = kind === "health" ? `rgb(${Math.round(155 * (1 - t))},${Math.round(155 * t)},0)` : `rgb(0,${Math.round(155 * t)},${Math.round(150 * (1 - t))})`;
    const n = document.createElement("b");
    n.textContent = text ?? String(Math.round(v * 100));
    b.append(i, n);
    return b;
  }

  private control(s: State, name: string, args: string[]): HTMLElement | null {
    const g = s.gnomes.find((x) => x.id === Number(args[0]));
    if (!g) return null;
    if (name === "Slot") return Object.assign(document.createElement("span"), { className: "dslot" });
    if (name === "Healthbar") {
      const v = { atr_Hitpoints: g.hp, atr_Nutrition: g.nutrition, atr_Alertness: g.alertness, atr_Mood: g.mood }[args[1]] ?? 0;
      return this.bar(v, "health");
    }
    // The experience kinds the jungle has; the others (metal, alchemy, service, the weapons') stay empty there.
    const xp = g.xp as Record<string, number>;
    if (name === "Attribbar") return this.bar(args[1].startsWith("exp_F_") ? fightParts(g.xp)[args[1].slice(4) as FightPart] : (xp[args[1].replace(/^exp_/, "")] ?? 0), "attrib");
    if (name === "Attribrangebar") return this.bar(["Nahrung", "Holz", "Stein", "Metall", "Transport", "Energie", "Service"].reduce((n, k) => n + (xp[k] ?? 0), 0) / 7, "attrib");
    if (name === "EditName") {
      const inp = document.createElement("input");
      inp.className = "dname f1";
      inp.value = g.name;
      inp.maxLength = 16;
      inp.dataset.el = "gnomeName";
      inp.setAttribute("aria-label", this.host.tr("Name"));
      const done = () => {
        const v = inp.value.trim();
        if (v && v !== g.name) this.host.send({ c: "rename", gnome: g.id, name: v });
        this.key = "";
      };
      inp.addEventListener("change", done);
      inp.addEventListener("keydown", (e) => (e.stopPropagation(), e.key === "Enter" && inp.blur()));
      inp.addEventListener("keyup", (e) => e.stopPropagation());
      return inp;
    }
    return null;
  }

  // ---- the pages ----------------------------------------------------------------------------------------------

  /** A gnome's days (info_gnomes.tcl: (gettime - GnomeAge) / 1800). */
  private age(s: State, g: Gnome): number {
    return Math.floor(ageOf(s, g) / (1800 * TICKS_PER_S));
  }

  private gnomeName(m: Markup, s: State, id: number | undefined): string {
    if (id === undefined || id === 0) return "";
    const g = s.gnomes.find((x) => x.id === id);
    if (!g) return this.lmsg("dead!", "dead!");
    // (gnomename: the selected one is plain words, the others links that centre on and select them.)
    return this.host.selected() === id ? g.name : m.link(g.name, () => (this.host.pick("gnome", id), (this.key = ""), this.render()));
  }

  /** Dwarfs (info_gnomes.tcl): five tables, one line per gnome and baby. */
  private gnomes(s: State, m: Markup) {
    const L = (k: string, en: string) => this.lmsg(k, en);
    m.print("/(fn2)");
    m.print(`/(ac)${L("Zwerge", "Dwarves")}`);
    m.print("/p");
    m.print("/(fn1,ls2,ml5,mr5,al)");
    const list = s.gnomes.filter((g) => g.owner === this.host.seat()).sort((a, b) => a.id - b.id);
    if (!list.length) return;
    // gnomeinfo_tablehead
    m.print("/(fn1)");
    const modes: [GnomeMode, string, string][] = [["standard", "Standard", "Standard"], ["production", "Produktion", "Production"], ["fight", "Fight", "Fight"], ["inventory", "Inventory", "Inventory"], ["family", "Family", "Family"]];
    for (const [mode, k, en] of modes) m.print(`/(tx   )${mode === this.mode ? L(k, en) : m.link(L(k, en), () => ((this.mode = mode), (this.key = ""), this.render()))}`);
    m.print("/p");
    m.print("/p");
    const head = (cols: [string, string][], xi: number) => {
      m.print("/(fn0)");
      let x = 10;
      cols.forEach(([k, en], n) => {
        m.print(`/(ta${x})${L(k, en)}`);
        x += n === 0 ? 90 : xi;
      });
      m.print("/p");
    };
    if (this.mode === "standard") head([["Name", "Name"], ["Ges.", "Hea."], ["Ern.", "Nut."], ["Aufm.", "Ale."], ["Stimm.", "Mood"], ["Age", "Age"]], 60);
    if (this.mode === "fight") head([["Name", "Name"], ["Kampf", "Fight"], ["Schwertkampf", "Sword"], ["Zweihand", "Two-h."], ["Verteid.", "Def."], ["Ballist.", "Ballist."], ["Kungfu", "Kungfu"]], 60);
    if (this.mode === "production") head([["Name", "Name"], ["Summe", "Sum"], ["Nahrung", "Food"], ["Holz", "Wood"], ["Steine", "Stones"], ["Metalle", "Metals"], ["Transp.", "Transp."], ["Alchemie", "Alchemy"], ["Service", "Service"]], 60);
    if (this.mode === "inventory") head([["Name", "Name"]], 60);
    if (this.mode === "family") head([["Name", "Name"], ["Partner", "Partner"], ["Mutter", "Mother"], ["Vater", "Father"], ["Kinder", "Children"]], 100);
    for (const g of list) {
      const id = g.id;
      let x = 10;
      const xi = this.mode === "family" ? 100 : 60;
      m.print("/(fn1)");
      if (this.mode === "family") m.print(`/(ta${x})/(ccEditName ${id})`);
      else m.print(`/(ta${x})${this.gnomeName(m, s, id)}`);
      x += 90;
      m.print("/(fn0)");
      if (this.mode === "standard") {
        for (const a of ["atr_Hitpoints", "atr_Nutrition", "atr_Alertness", "atr_Mood"]) (m.print(`/(ta${x})/(ccHealthbar ${id} ${a})`), (x += xi));
        x += 10;
        m.print(`/(ta${x})${this.age(s, g)}`);
        // Its gears off; else its free time, or at work (looking for work, or at it).
        const img = !g.auto ? "S_Autoprodoff" : !working(s, g) ? "S_Freizeit" : g.job ? "S_Arbeiszeit2" : "S_Arbeiszeit";
        x += 30;
        m.print(`/(ta${x})/(iidata/gui/icons/${img}.tga)  `);
        const wp = g.baby ? undefined : s.buildings.find((b) => b.id === g.prefer);
        if (wp) {
          x += 30;
          m.print(`/(ta${x})/(iidata/gui/icons/S_Gelock.tga)  `);
          x += 30;
          m.print(`/(ta${x})${this.host.name(wp.kind)}`);
        }
      } else if (this.mode === "production") {
        m.print(`/(ta${x})/(ccAttribrangebar ${id})`);
        x += xi;
        for (const a of ["Nahrung", "Holz", "Stein", "Metall", "Transport", "Energie", "Service"]) (m.print(`/(ta${x})/(ccAttribbar ${id} exp_${a})`), (x += xi));
      } else if (this.mode === "fight") {
        for (const a of ["Kampf", "F_Sword", "F_Twohanded", "F_Defense", "F_Ballistic", "F_Kungfu"]) (m.print(`/(ta${x})/(ccAttribbar ${id} exp_${a})`), (x += xi));
      } else if (this.mode === "inventory") {
        // gnomeinfo_inventory: its things' icons by class, then its empty slots.
        m.print("/(fn0)/(ta80)/(bo-10)");
        x = 90;
        const kinds = g.inv.map((h) => (h.kind === "Kiste" && h.holds ? h.holds : h.kind)).sort();
        for (const k of kinds) (m.print(`/(ta${x})/(iidata/texture/classicons/${k}.tga)  `), (x += 31));
        m.print("/(fn0)/(ta80)/(bo0)");
        for (let n = kinds.length; n < INV.slots; n++) (m.print(`/(ta${x})/(ccSlot ${id})`), (x += 31));
        m.print("/(fn0)/(bo0)");
      } else {
        m.print(`/(ta${x})${this.gnomeName(m, s, g.partner)}`);
        x += xi;
        m.print(`/(ta${x})${this.gnomeName(m, s, g.mother)}`);
        x += xi;
        m.print(`/(ta${x})${this.gnomeName(m, s, g.father)}`);
        x += xi;
        m.print(`/(ta${x})${s.gnomes.filter((c) => c.mother === id || c.father === id).map((c) => c.name).join(" ")}`);
        if (g.pregnant) m.print(`/(tx  )${L("schwanger", "pregnant")}`);
      }
      m.print("/p");
    }
    m.print("/p");
  }

  /** Production (info_prods.tcl): every facility by name with what it makes and how many are ordered. */
  private prods(s: State, m: Markup) {
    const seat = this.host.seat();
    m.print("/(fn2)");
    m.print(`/(ac)${this.lmsg("Produktion", "Production")}`);
    m.print("/p");
    m.print("/(fn1,ls2,ml5,mr5,al)");
    m.print("/(fn1)");
    const known = new Set(s.players[seat]?.known ?? []);
    type Row = { name: string; id: number; kind: BuildingKind; boxed: boolean; slots: Record<string, number> };
    const rows: Row[] = [
      ...s.buildings.filter((b) => b.owner === seat && b.built && BUILDINGS[b.kind].items.length).map((b) => ({ name: this.host.name(b.kind), id: b.id, kind: b.kind, boxed: false, slots: b.slots })),
      ...s.items.filter((i) => i.kind === "Kiste" && i.owner === seat && i.holds && BUILDINGS[i.holds as BuildingKind]?.items.length).map((i) => ({ name: this.host.name(i.holds!), id: i.id, kind: i.holds as BuildingKind, boxed: true, slots: {} })),
    ].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
    for (const r of rows) {
      // prodinfo_stats
      m.print("/(ls5)/(fn0)/(bo0)");
      m.print(`/(ta20)${m.link(r.name, () => this.host.pick(r.boxed ? "box" : "building", r.id))}/p`);
      m.print("/(fn0)/(ta80)/(bo-10)");
      let x = 50;
      if (r.boxed) m.print(`/(ta${x})/(iidata/gui/icons/unpack.tga)`);
      else
        for (const item of BUILDINGS[r.kind].items) {
          if (!known.has(item)) continue;
          const count = r.slots[item] ?? 0;
          m.print(`/(ta${x})/(iidata/texture/classicons/${item}.tga)`);
          // (Ten is the original's endless: "oo".)
          if (count < 0 || count >= 10) m.print(`/(ta${x + 25})oo`);
          else if (count > 0) m.print(`/(ta${x + 25})${count}`);
          x += 38;
        }
      m.print("/(ls15)/p/(fn0)/(bo0)");
    }
  }

  /** Pedigree (info_stammbaum.tcl): the selected gnome's picture, parents, partner and children. */
  private pedigree(s: State, m: Markup) {
    const L = (k: string, en: string) => this.lmsg(k, en);
    m.print("/(fn2)");
    m.print(`/(ac)${L("Stammbaum", "Pedigree")}`);
    m.print("/p/p");
    m.print("/(ls2,ml5,mr5)");
    const g = s.gnomes.find((x) => x.id === this.host.selected() && x.owner === this.host.seat());
    if (!g) {
      m.print("/(fn2)");
      m.print(`/(ac)${L("BitteeinenZwerganwaehlen", "please, select dwarf")}`);
      m.print("/p");
      return;
    }
    const parent = (id: number | undefined) => (id === undefined || id === 0 ? "-----" : this.gnomeName(m, s, id));
    // The children: its own, else its partner's (infowin_pedigreeshow).
    let children = s.gnomes.filter((c) => c.mother === g.id || c.father === g.id);
    if (!children.length && g.partner) children = s.gnomes.filter((c) => c.mother === g.partner || c.father === g.partner);
    m.print("/(ml15,mr15,ls0,hp3)");
    m.print(`/(is5)/(ildata/gui/docpix/${g.baby ? "baby" : g.female ? "frau" : "mann"}_wiggles.tga)`);
    m.print(`${g.name}/p/p/(al)`);
    m.print("/(fn1)");
    m.print(`${L("Mother: ", "Mother: ")}/(tb55)${parent(g.mother)} /p/p`);
    m.print(`${L("Father: ", "Father: ")}/(tb55)${parent(g.father)}/p/p`);
    if (g.partner) m.print(`${L("Partner: ", "Partner: ")}/(tb55)${this.gnomeName(m, s, g.partner)}/p/p`);
    if (children.length) {
      m.print(children.length === 1 ? L("Child: ", "Child: ") : L("Children: ", "Children: "));
      m.print("/(ls5)");
      for (const c of children) m.print(`/(tb55)${this.gnomeName(m, s, c.id)}/p`);
    }
    m.print("/p");
  }

  /**
   * Questlog (diary_15.tcl, onlinehelputils.tcl questlog): each quest given, in the order it was given, as an entry
   * of a title and its text or "done"; the hint of the moment last, as one more entry. The layout codes are the
   * diary's own (QUESTLOG_STYLE).
   */
  private questlog(s: State, m: Markup) {
    const st = QUESTLOG_STYLE;
    const done = new Set(s.story.done ?? []);
    // An entry: its title, its lines, and the space after it (none after the hint, the page's end).
    type Entry = { title: string; lines: string[]; after: string };
    const entries: Entry[] = s.story.quests.map((id) => ({
      title: `/(txq${id})`,
      lines: [done.has(id) ? this.lmsg("Quest Done", "Quest Done") : `/(txq${id}t)`],
      after: "/p/p/p",
    }));
    const help = this.host.help();
    m.print(st.page + st.heading);
    m.print(this.lmsg("Questlog", "Questlog"));
    m.print(st.gap);
    if (!entries.length) {
      m.print(st.none);
      m.print(this.lmsg("No Quests", "No Quests"));
      m.print("/p");
      return;
    }
    if (help) entries.push({ title: `/(tx${help.title})`, lines: help.lines.map((l) => `/(tx${l})/p/p`), after: "" });
    for (const e of entries) {
      m.print(st.title + e.title + "/p" + st.text);
      for (const line of e.lines) m.print(line);
      if (e.after) m.print(e.after);
    }
    // The diary's words come from the installer's file: filled in when it is read.
    const spans = [...m.el.querySelectorAll<HTMLElement>("span")];
    // (Each title marked with its quest, for a line of the newsticker that opens the log at it: questAt.)
    for (const id of s.story.quests) for (const sp of spans) if (sp.textContent === `q${id}`) sp.dataset.quest = id;
    for (const id of s.story.quests)
      void this.host.quest(id).then((q) => {
        for (const sp of spans) {
          if (sp.textContent === `q${id}`) sp.textContent = q?.title ?? id;
          else if (sp.textContent === `q${id}t`) sp.textContent = q?.text ?? "";
        }
      });
  }

  /**
   * Help (F1, the menu's Help): the travel diary, the original's guide to the game (engine-re.md: the entry `help`
   * runs diary_1.tcl): its list of days, each a page of its own with the way on at its foot. The words are the
   * installer's, in the languages it has.
   */
  private help(m: Markup) {
    const name = this.diary;
    m.print("/(ml15,mr15,ls0,hp3)");
    void this.host.page(name).then((prints) => {
      if (this.page !== "help" || this.diary !== name) return;
      const to = (page: string) => () => ((this.diary = page), (this.key = ""), (this.scroll.scrollTop = 0), this.render());
      for (const p of prints ?? [`/(ac)/(fn2)${this.lmsg("Help", "Help")}/p`]) {
        if (!p.startsWith(DOC_LINK)) m.print(p);
        else {
          const [, page, words] = p.split(DOC_LINK);
          m.print(`${m.link(words, to(page))}/p`);
        }
      }
      // (Ours: the way back to the list of days from a day's page; the original's window has a back arrow.)
      if (name !== "diary_1") m.print(`/(al)/(fn0)/p${m.link(this.lmsg("Help", "Help"), to("diary_1"))}/p`);
      m.print("/p");
    });
  }

  /** A text window's page: what its script prints (story.ts loadTextWin), drawn as it comes; its own links (DOC_ACT)
   * in the installer's words, doing what the script's command does. */
  private textwin(m: Markup) {
    const name = this.textName;
    void this.host.text(name).then((prints) => {
      if (this.page !== "text" || this.textName !== name) return;
      const own = new RegExp(`${DOC_ACT}([^${DOC_ACT}]*)${DOC_ACT}([^${DOC_ACT}]*)${DOC_ACT}`, "g");
      for (const p of prints ?? []) m.print(p.replace(own, (_, cmd: string, key: string) => m.link(this.host.lmsg(key) ?? this.host.tr("Continue"), () => this.act(cmd))));
      m.print("/p");
    });
  }

  /**
   * A text page's own link (story.ts DOC_ACT): the scripts' GameObserver call it makes, as the rules' command. Win_CF's
   * and Win_CW's Continue (the GameObserver's ExecBroadcastWin with RestartCF or RestartCW): the next round
   * for everyone, its window closed.
   */
  private act(cmd: string) {
    if (/ExecBroadcastWin\s+Restart(?:CF|CW)\b/.test(cmd)) this.host.send({ c: "round" }), this.close();
  }

  /**
   * Techtree: the class's help page (tt_<class>.tcl: its picture, its name, what it is for) and under it what it
   * makes (onlinehelputils.tcl inventionlinks: two to a line, a link once invented). It opens at the fireplace, where
   * every chain starts.
   */
  private techtree(s: State, m: Markup, cls: string) {
    const known = new Set(s.players[this.host.seat()]?.known ?? []);
    m.print("/(ml15,mr15,ls0,hp3)");
    void this.host.page(`tt_${cls}`).then((prints) => {
      if (this.page !== "techtree" || this.tt !== cls) return;
      for (const p of prints ?? [`/(ac)/(fn1) ${this.host.name(cls)} /p/p/(ab)`]) m.print(p);
      // inventionlinks
      m.print("/(al)/p/p");
      const items = (BUILDINGS as Record<string, { items: string[] } | undefined>)[cls]?.items ?? [];
      items.forEach((item, n) => {
        const name = this.host.name(item);
        m.print(known.has(item) ? m.link(name, () => ((this.tt = item), (this.key = ""), (this.scroll.scrollTop = 0), this.render())) : name);
        m.print(n % 2 === 1 ? "/p " : "/(tb50)");
      });
      // (Ours: the way back to the tree, which the original has as its own window beside this one.)
      m.print(`/p/p${m.link(this.lmsg("Techtree", "Techtree"), () => ((this.tt = null), (this.key = ""), this.host.placed(), this.render()))}/p`);
      m.print("/p");
    });
  }

  /** The tree's window is the engine's wide one (50 from every edge); a class's page is the page window. */
  get wide(): boolean {
    return this.page === "techtree" && !this.tt;
  }

  /**
   * Techtree (F5) is a tree the engine draws (ViWinTechTree, docs/engine-re.md): its title in the big font, then the
   * tech tree from Feuerstelle, each node's children its products, sorted; a node that is enabled (invented) opens
   * tt_<Class>.tcl in the page window. How the engine draws a node was not read: here its class icon and name, dim
   * until invented, joined to its parent by lines.
   */
  private tree(s: State, m: Markup) {
    const known = new Set(s.players[this.host.seat()]?.known ?? []);
    m.print(`/(ac)/(fn2)${this.lmsg("Techtree", "Techtree")}/p`);
    const seen = new Set<string>();
    const node = (cls: string): HTMLElement => {
      seen.add(cls);
      const li = document.createElement("li");
      const b = document.createElement("span");
      b.className = `tnode f1 ${known.has(cls) ? "dlink" : "off"}`;
      b.dataset.el = `tt${cls}`;
      const im = new Image();
      im.alt = "";
      void this.host.gui(this.host.icon(cls)).then((u) => (u ? (im.src = u) : im.remove()));
      b.append(im, this.host.name(cls));
      if (known.has(cls)) b.addEventListener("click", () => ((this.tt = cls), (this.key = ""), (this.scroll.scrollTop = 0), this.host.placed(), this.render()));
      li.append(b);
      // Only what the player has opens out (the engine: a node not enabled gets no children, so the tree ends in
      // the red "?" names one step past what is known; The owner 2026-11-22 "reveals too much compared to original"), the
      // enabled ones first, then by name.
      const kids = !known.has(cls) ? [] : ((BUILDINGS as Record<string, { items: string[] } | undefined>)[cls]?.items ?? []).filter((k) => !k.startsWith("_") && !seen.has(k)).sort((a, b) => Number(known.has(b)) - Number(known.has(a)) || (a < b ? -1 : a > b ? 1 : 0));
      if (kids.length) {
        const ul = document.createElement("ul");
        for (const k of kids) if (!seen.has(k)) ul.append(node(k));
        li.append(ul);
      }
      return li;
    };
    const ul = document.createElement("ul");
    ul.className = "dtree";
    ul.append(node("Feuerstelle"));
    m.el.append(ul);
  }
}
