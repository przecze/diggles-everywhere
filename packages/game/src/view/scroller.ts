// The engine's scroller: the credits a scene rolls over the picture (Diggles.exe 2026-12-03:
// the Tcl command `scroller start <file> | stop | running` the engine, its start the engine, the stream's reader
// The engine, the rows' the engine, a slide's the engine, the frame's step the engine, the drawing
// The engine; docs/engine-re.md "The scroller"). The scenes that roll one: the closing (st019_end_2:
// the logo, the credits with their photographs, a last joke), the lava world's party (lav_450) and Odin's (unq_ende),
// each a mock roll of names before the story goes on.
//
// A file (data/gui/scroller*.bin) is a gzip'd stream of little-endian 32-bit words, a token and its payload:
//   1, 10            a row ends               2 + 1024 ARGB words   a 32 x 32 picture tile
//   3                an empty cell            4 + colour            a tile of one colour
//   5 + n            the rows' width in cells 6 + n                 their alignment: 0 left, 1 centred, 2 right
//   7 + float        speed, rows a second     8 + float             a gap of that share of the screen's height
//   9 + float        a pause, seconds         11 + 7 words          a slide (below)
// A row's first cell stands where its alignment puts a row of that width on the screen's columns (the screen's width
// in 32-pixel columns, rounded up); a row with no cell takes no room. Rows come up from under the screen's bottom edge,
// each 32 pixels below the one before, speed x 32 pixels a second; they are read only as the bottom edge reaches the
// last one, so a slide, a pause or a new speed placed between rows comes when the rows before it have come up. A gap
// of g leaves (the screen's height x g / 32, rounded down) - 1 empty rows. A slide (cols, rows, ax, ay, in, hold, out,
// then cols x rows tiles: 2, 4, or any other token for none) stands still at (screen - its size) x (ax, ay), fades in
// over `in` seconds, is held, fades out over `out`. All of it is drawn plainly over what is there (shader
// interface_blend_filter: src alpha, 1 - src alpha, filtered), the slides at their fade. A new start drops what was
// rolling; with no row and no slide left (rows gone over the top edge) the scroller ends by itself.
//
// The screen it lays out on: the files were made for 1024 x 768 (only from that width are the credits' photographs,
// a tenth of the free width in from the left, clear of the names on the right); a phone gets the smallest screen they
// fit, 800 x 600, for its larger letters. Ours is the drawing box scaled up to at least that.

type Files = (name: string) => Promise<Uint8Array | null>;

const TILE = 32;
/** The screen the credits lay out on, at least: wide screens, and a phone's. */
const LAYOUT = { wide: [1024, 768], phone: [800, 600] } as const;

/** Where the credits draw, in CSS pixels, and whether it is a phone's (the smaller layout screen). */
export interface CreditsBox {
  w: number;
  h: number;
  phone: boolean;
}

interface Row {
  /** Its top in the roll (the first row at 0, each next 32 lower). */
  y: number;
  /** Its tiles side by side from its first cell, or null for a row of empty cells. */
  img: HTMLCanvasElement | null;
  align: number;
  cols: number;
}

interface Slide {
  img: HTMLCanvasElement;
  cols: number;
  rows: number;
  ax: number;
  ay: number;
  fadeIn: number;
  hold: number;
  fadeOut: number;
  /** Seconds since it came. */
  t: number;
}

/** The stream's tokens, read one at a time as the roll needs them. */
class Stream {
  private at = 0;
  private data: Uint8Array;
  private view: DataView;
  constructor(data: Uint8Array) {
    this.data = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  /** The next token's type, or null at the end (or an unknown token, which ends it as the engine's reader does). */
  next(): number | null {
    if (this.at + 4 > this.data.length) return null;
    const t = this.view.getUint32(this.at, true);
    this.at += 4;
    return t <= 11 ? t : null;
  }
  u32(): number {
    const v = this.at + 4 <= this.data.length ? this.view.getUint32(this.at, true) : 0;
    this.at += 4;
    return v;
  }
  f32(): number {
    const v = this.at + 4 <= this.data.length ? this.view.getFloat32(this.at, true) : 0;
    this.at += 4;
    return v;
  }
  /** A tile's 1024 ARGB words as RGBA pixels. */
  tile(): ImageData {
    const px = new ImageData(TILE, TILE);
    const d = px.data;
    const src = this.data.subarray(this.at, Math.min(this.data.length, this.at + 4096));
    for (let i = 0; i + 3 < src.length; i += 4) (d[i] = src[i + 2]), (d[i + 1] = src[i + 1]), (d[i + 2] = src[i]), (d[i + 3] = src[i + 3]);
    this.at += 4096;
    return px;
  }
  /** A tile of one colour (an ARGB word). */
  solid(): ImageData {
    const c = this.u32();
    const px = new ImageData(TILE, TILE);
    const d = px.data;
    for (let i = 0; i < d.length; i += 4) (d[i] = (c >>> 16) & 255), (d[i + 1] = (c >>> 8) & 255), (d[i + 2] = c & 255), (d[i + 3] = c >>> 24);
    return px;
  }
  /** A token's payload left unread (a slide's cell that is no tile). */
  skip(t: number) {
    if (t === 2) this.at += 4096;
    else if (t >= 4 && t <= 9) this.at += 4;
    else if (t === 11) this.at += 28;
  }
}

/** Tiles at their cells, drawn into one picture (cells without a tile stay clear). */
function picture(cells: (ImageData | null)[], cols: number): HTMLCanvasElement | null {
  const used = cells.reduce((n, c, i) => (c ? i + 1 : n), 0);
  if (!used) return null;
  const w = Math.min(cols, used);
  const c = document.createElement("canvas");
  c.width = w * TILE;
  c.height = Math.ceil(used / cols) * TILE;
  const g = c.getContext("2d");
  if (!g) return null;
  cells.forEach((px, i) => px && g.putImageData(px, (i % cols) * TILE, Math.floor(i / cols) * TILE));
  return c;
}

export class Scroller {
  readonly el = document.createElement("canvas");
  private g: CanvasRenderingContext2D | null = null;
  private stream: Stream | null = null;
  private rows: Row[] = [];
  private slides: Slide[] = [];
  /** How far the roll has come up, in its pixels (a row stands at y - offset); a start puts it a screen under. */
  private offset = 0;
  private speed = 1;
  private pause = 0;
  private align = 0;
  private cols = 0;
  /** Which start the file on its way belongs to (a stop or a new start meanwhile drops it). */
  private gen = 0;
  private shown = false;

  private files: Files;
  private box: () => CreditsBox;

  constructor(files: Files, box: () => CreditsBox) {
    this.files = files;
    this.box = box;
    Object.assign(this.el.style, { position: "absolute", left: "0", top: "0", pointerEvents: "none", display: "none" });
    this.el.dataset.el = "credits";
  }

  /** `scroller start <file>`: what rolled is dropped, the file's roll starts a screen under the bottom edge. */
  start(path: string) {
    this.stop();
    const gen = ++this.gen;
    // (The scripts name it as the game's data folder has it: data/gui/scroller3.bin, "Data\\GUI\\scroller2.bin".)
    const name = path.replace(/\\+/g, "/").replace(/^\/+/, "").toLowerCase();
    void this.files(name)
      .then(async (raw) => {
        if (!raw || gen !== this.gen) return;
        // (Gzip'd as the installer has it; a copy already unpacked is read as it is.)
        const data = raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()) : raw;
        if (gen !== this.gen) return;
        this.stream = new Stream(data);
        this.offset = -this.screen().h;
        this.speed = 1;
        this.pause = 0;
      })
      .catch(() => undefined);
  }

  /** `scroller stop` (and the closing's trigger as it goes): nothing rolls any more. */
  stop() {
    this.gen++;
    this.stream = null;
    this.rows = [];
    this.slides = [];
    if (this.shown) (this.shown = false), (this.el.style.display = "none");
  }

  /** The screen the roll lays out on (its own pixels), and how many CSS pixels one of them is. */
  private screen(): { w: number; h: number; k: number } {
    const b = this.box();
    const [mw, mh] = b.phone ? LAYOUT.phone : LAYOUT.wide;
    const k = Math.max(1e-3, Math.min(b.w / mw, b.h / mh));
    return { w: b.w / k, h: b.h / k, k };
  }

  /** The frame's step: the roll comes up, rows are read as the bottom edge reaches them, slides fade; then drawn. */
  frame(dt: number) {
    if (!this.stream && !this.rows.length && !this.slides.length) return;
    const scr = this.screen();
    // (Aged first: a slide read in this frame starts at 0.)
    for (const s of this.slides) s.t += dt;
    if (this.pause > 0) this.pause -= dt;
    else this.offset += this.speed * TILE * dt;
    // Gone over the top edge.
    while (this.rows.length && this.offset > this.rows[0].y + TILE) this.rows.shift();
    while (this.stream && (!this.rows.length || scr.h + this.offset >= this.rows[this.rows.length - 1].y)) this.readRow(scr);
    this.slides = this.slides.filter((s) => s.t < s.fadeIn + s.hold + s.fadeOut);
    if (!this.stream && !this.rows.length && !this.slides.length) return this.stop();
    this.draw(scr);
  }

  /** One row of the stream (and the settings, gaps, pauses and slides before its end). */
  private readRow(scr: { w: number; h: number }) {
    const s = this.stream;
    if (!s) return;
    const last = this.rows[this.rows.length - 1];
    const row: Row = { y: last ? last.y + TILE : 0, img: null, align: this.align, cols: this.cols };
    this.rows.push(row);
    const cells: (ImageData | null)[] = [];
    let started = false;
    let gap = 0;
    for (;;) {
      const t = s.next();
      if (t === null) {
        this.stream = null;
        break;
      }
      if (t === 1 || t === 10) break;
      if (t === 2 || t === 3 || t === 4) {
        // (The row's alignment and width as they are at its first cell.)
        if (!started) (started = true), (row.align = this.align), (row.cols = this.cols);
        cells.push(t === 2 ? s.tile() : t === 4 ? s.solid() : null);
      } else if (t === 5) this.cols = s.u32();
      else if (t === 6) this.align = s.u32();
      else if (t === 7) this.speed = s.f32();
      else if (t === 9) this.pause = s.f32();
      else if (t === 11) this.readSlide(s);
      else if (t === 8) {
        gap = Math.trunc((scr.h * s.f32()) / TILE) - 1;
        break;
      }
    }
    // A row with no cell takes no room: the next comes where it stood. A gap's empty rows start where it stood.
    const at = row.y;
    if (!started) row.y -= TILE;
    else row.img = picture(cells, Math.max(1, cells.length));
    for (let i = 0; i < gap; i++) this.rows.push({ y: at + TILE * i, img: null, align: 0, cols: 0 });
  }

  private readSlide(s: Stream) {
    const cols = s.u32();
    const rows = s.u32();
    const [ax, ay, fadeIn, hold, fadeOut] = [s.f32(), s.f32(), s.f32(), s.f32(), s.f32()];
    const cells: (ImageData | null)[] = [];
    for (let i = 0; i < cols * rows; i++) {
      const t = s.next();
      if (t === 2) cells.push(s.tile());
      else if (t === 4) cells.push(s.solid());
      else cells.push(null), t !== null && s.skip(t);
    }
    const img = cols > 0 ? picture(cells, cols) : null;
    if (img) this.slides.push({ img, cols, rows, ax, ay, fadeIn, hold, fadeOut, t: 0 });
  }

  /** A slide's alpha at its age: up over its fade in, held, down over its fade out. */
  private static alpha(s: Slide): number {
    const a = s.t < s.fadeIn ? s.t / s.fadeIn : s.t < s.fadeIn + s.hold ? 1 : (s.fadeIn + s.hold + s.fadeOut - s.t) / s.fadeOut;
    return Math.max(0, Math.min(1, a));
  }

  private draw(scr: { w: number; h: number; k: number }) {
    const b = this.box();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(b.w * dpr);
    const H = Math.round(b.h * dpr);
    if (this.el.width !== W || this.el.height !== H) {
      this.el.width = W;
      this.el.height = H;
      Object.assign(this.el.style, { width: `${b.w}px`, height: `${b.h}px` });
      this.g = null;
    }
    if (!this.shown) (this.shown = true), (this.el.style.display = "block");
    const g = (this.g ??= this.el.getContext("2d"));
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.imageSmoothingEnabled = true;
    // Device pixels a pixel of the roll's screen; rows snapped to whole device pixels so that they meet without a seam.
    const k = scr.k * dpr;
    const columns = Math.ceil(scr.w / TILE);
    for (const r of this.rows) {
      if (!r.img || r.y > scr.h + this.offset) continue;
      const first = r.align === 1 ? Math.trunc((columns - r.cols) / 2) : r.align === 2 ? columns - r.cols : 0;
      const x0 = Math.round(first * TILE * k);
      const y0 = Math.round((r.y - this.offset) * k);
      const y1 = Math.round((r.y - this.offset + TILE) * k);
      g.drawImage(r.img, x0, y0, Math.round((first * TILE + r.img.width) * k) - x0, y1 - y0);
    }
    for (const s of this.slides) {
      const a = Scroller.alpha(s);
      if (a <= 0) continue;
      g.globalAlpha = a;
      const x0 = Math.round((scr.w - s.cols * TILE) * s.ax * k);
      const y0 = Math.round((scr.h - s.rows * TILE) * s.ay * k);
      g.drawImage(s.img, x0, y0, Math.round(s.img.width * k), Math.round(s.img.height * k));
    }
    g.globalAlpha = 1;
  }
}
