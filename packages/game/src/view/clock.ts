// The clock, bottom right (the manual's "Clock / Arranging a Daily Schedule"; GNOME_BEHAVIOR_COMPLETE_RE §7.1): 12
// hours on one hand, no day and night. With a gnome selected its working time is the yellow arc, the rest leisure;
// drag the sun (the start) or the moon (the end) to move them, a left click in the middle moves the shift an hour on,
// a right click an hour back. The gears beside it switch the gnome's automatic work (off: the X in the gnome list).
// Under it the date, day.month.year; a Diggles day is 30 minutes (one turn of the hand).
// Art: gui/buttons/Uhr_normal (the dial), UhrButtonTag / UhrButtonNacht (the sun and moon knobs),
// icons/Autoprod_On / _Off (the gears).
import { CLOCK } from "../jungle/data.ts";
import { type Gnome, type State, hourOf } from "../jungle/state.ts";

type Load = (name: string) => Promise<Uint8Array | ArrayBuffer | null>;
type Shift = Gnome["shift"];
type ClockCommand = { c: "worktime"; gnome: number; start: number; len: number } | { c: "auto"; gnome: number; on: boolean };

const ART = { dial: "gui/buttons/Uhr_normal.png", sun: "gui/buttons/UhrButtonTag.png", moon: "gui/buttons/UhrButtonNacht.png" };
/** Open (asked the owner): how many days the original's month and year have; the screenshots show only 1.1.1, 3.1.1. */
const DAYS_PER_MONTH = 30;
const MONTHS = 12;

export class Clock {
  readonly el = document.createElement("div");
  private canvas = document.createElement("canvas");
  private gears = document.createElement("button");
  private date = document.createElement("div");
  private art: Partial<Record<keyof typeof ART, ImageBitmap>> = {};
  private s: State | null = null;
  private g: Gnome | null = null;
  /** The gnomes its settings go to: every one selected (the shown one among them). */
  private group: Gnome[] = [];
  /** The shift being dragged (shown until the rules have it). */
  private preview: Shift | null = null;
  private grab: "sun" | "moon" | null = null;
  private icon: (key: string, title: string) => HTMLElement;
  private tr: (s: string) => string;
  private send: (c: ClockCommand) => void;

  constructor(load: Load, icon: (key: string, title: string) => HTMLElement, tr: (s: string) => string, send: (c: ClockCommand) => void) {
    this.icon = icon;
    this.tr = tr;
    this.send = send;
    this.el.className = "clock";
    this.el.dataset.el = "clock";
    this.canvas.dataset.el = "clockFace";
    this.gears.className = "tool gears";
    this.gears.dataset.el = "gears";
    this.date.className = "date";
    this.date.dataset.el = "date";
    this.el.append(this.canvas, this.gears, this.date);
    for (const [k, f] of Object.entries(ART) as [keyof typeof ART, string][])
      void load(f)
        .then((b) => (b ? createImageBitmap(new Blob([b as BlobPart], { type: "image/png" })) : null))
        .then((im) => im && ((this.art[k] = im), this.draw()))
        .catch(() => {});
    // All selected to the same, the shown one's opposite.
    this.gears.addEventListener("click", () => {
      if (!this.g) return;
      const on = !this.g.auto;
      for (const g of this.targets()) if (g.auto !== on) this.send({ c: "auto", gnome: g.id, on });
    });
    this.canvas.addEventListener("pointerdown", this.down);
    this.canvas.addEventListener("pointermove", this.move);
    this.canvas.addEventListener("pointerup", this.up);
    this.canvas.addEventListener("pointercancel", () => ((this.grab = null), (this.preview = null), this.draw()));
    this.canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.nudge(-1);
    });
    this.resize(150);
  }

  resize(px: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(px * dpr);
    this.canvas.style.width = this.canvas.style.height = `${px}px`;
    this.draw();
  }

  /** The state, and the gnome whose working time it shows (none: only the hand). */
  update(s: State, g: Gnome | null, group: Gnome[] = g ? [g] : []) {
    this.s = s;
    this.group = group;
    if (g?.id !== this.g?.id) this.preview = null;
    this.g = g;
    if (this.preview && g && g.shift.start === this.preview.start && g.shift.len === this.preview.len && !this.grab) this.preview = null;
    const day = Math.floor(s.tick / (CLOCK.hourTicks * CLOCK.hours));
    const text = `${(day % DAYS_PER_MONTH) + 1}.${(Math.floor(day / DAYS_PER_MONTH) % MONTHS) + 1}.${Math.floor(day / DAYS_PER_MONTH / MONTHS) + 1}`;
    if (this.date.textContent !== text) this.date.textContent = text;
    this.gears.style.visibility = g ? "" : "hidden";
    const key = g ? (g.auto ? "on" : "off") : "";
    if (this.gears.dataset.k !== key) {
      this.gears.dataset.k = key;
      const title = g?.auto ? this.tr("Automatic work on: tap to give it only your orders") : this.tr("Automatic work off: tap to let it work by itself");
      this.gears.title = title;
      this.gears.setAttribute("aria-label", title);
      this.gears.replaceChildren(this.icon(g?.auto === false ? "autoOff" : "auto", title));
    }
    this.canvas.title = g ? this.tr("%1's working time: drag the sun or the moon").replace("%1", g.name) : this.tr("The clock");
    this.draw();
  }

  // ---- drawing -------------------------------------------------------------------------------------------------

  private draw() {
    const c = this.canvas.getContext("2d");
    if (!c) return;
    const W = this.canvas.width;
    const r = W / 2;
    c.clearRect(0, 0, W, W);
    c.save();
    c.translate(r, r);
    const dial = this.art.dial;
    if (dial) c.drawImage(dial, -r, -r, W, W);
    else {
      c.fillStyle = "rgba(40,36,30,.9)";
      c.beginPath();
      c.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      c.fill();
    }
    const shift = this.preview ?? this.g?.shift;
    if (shift && shift.len > 0) {
      // The working time: a yellow sector inside the numerals (the original's tan-yellow wedge).
      const a0 = angle(shift.start);
      const a1 = angle(shift.start + shift.len);
      c.fillStyle = "rgba(214,170,84,.72)";
      c.beginPath();
      c.moveTo(0, 0);
      if (shift.len >= CLOCK.hours) c.arc(0, 0, r * 0.58, 0, Math.PI * 2);
      else c.arc(0, 0, r * 0.58, a0, a1);
      c.closePath();
      c.fill();
    }
    if (this.s) {
      // The hand.
      const a = angle(hourOf(this.s));
      c.strokeStyle = "#f2ead2";
      c.lineCap = "round";
      c.lineWidth = r * 0.06;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5);
      c.stroke();
      c.fillStyle = "#cfc6ae";
      c.beginPath();
      c.arc(0, 0, r * 0.08, 0, Math.PI * 2);
      c.fill();
    }
    if (shift) {
      this.knob(c, "sun", angle(shift.start), r);
      this.knob(c, "moon", angle(shift.start + shift.len), r);
    }
    c.restore();
  }

  private knob(c: CanvasRenderingContext2D, k: "sun" | "moon", a: number, r: number) {
    const x = Math.cos(a) * r * 0.58;
    const y = Math.sin(a) * r * 0.58;
    const s = r * 0.3;
    const im = this.art[k];
    if (im) c.drawImage(im, x - s / 2, y - s / 2, s, s);
    else {
      c.fillStyle = k === "sun" ? "#f6e08a" : "#c8d0e0";
      c.beginPath();
      c.arc(x, y, s / 2.6, 0, Math.PI * 2);
      c.fill();
    }
  }

  // ---- input ------------------------------------------------------------------------------------------------------

  /** A point on the dial: its distance from the middle (0..1) and its hour. */
  private at(e: PointerEvent): { d: number; hour: number } {
    const b = this.canvas.getBoundingClientRect();
    const x = (e.clientX - b.left) / (b.width || 1) - 0.5;
    const y = (e.clientY - b.top) / (b.height || 1) - 0.5;
    const hour = ((Math.atan2(y, x) + Math.PI / 2) / (Math.PI * 2)) * CLOCK.hours;
    return { d: Math.hypot(x, y) * 2, hour: (hour + CLOCK.hours) % CLOCK.hours };
  }

  /**
   * A phone's small clock (the owner 11-08 17:57): only the time and the selected gnome's arc; a tap opens it big (`onOpen`)
   * to set the shift there, with the date and the gears.
   */
  compact = false;
  big = false;
  onOpen: (() => void) | null = null;

  private down = (e: PointerEvent) => {
    // Small: a tap opens it (on the press: the game below would take the pointer for a drag before the release).
    if (this.compact && !this.big) return void (e.stopPropagation(), e.preventDefault(), this.onOpen?.());
    if (!this.g || e.button !== 0) return;
    const p = this.at(e);
    const sh = this.g.shift;
    const near = (h: number) => {
      const d = Math.abs(((p.hour - h + CLOCK.hours * 1.5) % CLOCK.hours) - CLOCK.hours / 2);
      return d < 1.2 && p.d > 0.3;
    };
    // The moon first: at a full day both stand on one spot, and pulling the moon back is what's wanted.
    this.grab = near(sh.start + sh.len) ? "moon" : near(sh.start) ? "sun" : null;
    if (this.grab) {
      this.canvas.setPointerCapture(e.pointerId);
      this.preview = { ...sh };
    }
  };

  private move = (e: PointerEvent) => {
    if (!this.grab || !this.preview || !this.g) return;
    const hour = Math.round(this.at(e).hour) % CLOCK.hours;
    const end = (this.g.shift.start + this.g.shift.len) % CLOCK.hours;
    if (this.grab === "sun") {
      // The start moves; the end stays.
      const len = (end - hour + CLOCK.hours) % CLOCK.hours || (this.g.shift.len >= CLOCK.hours / 2 ? CLOCK.hours : 0);
      this.preview = { start: hour, len };
    } else {
      const len = (hour - this.g.shift.start + CLOCK.hours) % CLOCK.hours || (this.preview.len >= CLOCK.hours / 2 ? CLOCK.hours : 0);
      this.preview = { start: this.g.shift.start, len };
    }
    this.draw();
  };

  private up = (e: PointerEvent) => {
    if (this.compact && !this.big) return;
    if (!this.g) return;
    if (this.grab && this.preview) {
      const p = this.preview;
      this.grab = null;
      if (this.targets().some((g) => p.start !== g.shift.start || p.len !== g.shift.len)) this.shiftAll(p.start, p.len);
      else this.preview = null;
      return;
    }
    if (e.button === 0 && this.at(e).d < 0.35) this.nudge(1);
  };

  /** The middle of the clock: the whole shift an hour on (left) or back (right). */
  private nudge(by: number) {
    if (!this.g) return;
    const start = (this.g.shift.start + by + CLOCK.hours) % CLOCK.hours;
    this.preview = { start, len: this.g.shift.len };
    this.draw();
    this.shiftAll(start, this.g.shift.len);
  }

  private targets(): Gnome[] {
    return this.g ? (this.group.length ? this.group : [this.g]) : [];
  }

  /** The working time set for every gnome it acts on. */
  private shiftAll(start: number, len: number) {
    for (const g of this.targets()) if (g.shift.start !== start || g.shift.len !== len) this.send({ c: "worktime", gnome: g.id, start, len });
  }
}

/** An hour's angle on the canvas: XII at the top, clockwise. */
const angle = (hour: number) => (hour / CLOCK.hours) * Math.PI * 2 - Math.PI / 2;
