// The original's loading screen (Diggles.exe the engine 2026-11-16): the picture
// data/texture/misc/loading.tga, 800 x 600, centred on black, drawn at most every 500 ms while the game loads. Its alpha
// is not a transparency but an order of appearance: with the share loaded p, a pixel shows when its alpha is at least
// 255 - 255 p, and the pixels just under that line show at half their brightness. So the logo (alpha 255) is there
// first, then the stone behind it lights up from its bright right half to its dark edges as the loading goes on (the owner
// 2026-11-16 23:07-23:08: "the original loading screen", "nice progress anim and is localized", "logo with stone behind
// it lighting up as it loads"; before it the page showed a half-drawn game, or black with the HUD over it).
// The share loaded is ours: the files the game asked for and has, of all it asked for so far.

import { pixelsOf } from "./pixels.ts";
import { ownLanguage } from "./story.ts";

type Files = (name: string) => Promise<Uint8Array | null>;

export class LoadingScreen {
  readonly el = document.createElement("div");
  private canvas = document.createElement("canvas");
  // The screen around the picture where its shape isn't the screen's (a phone upright or sideways, a wide monitor):
  // the picture's own stone, tiled, never black bars (2026-11-16 23:28: "fill the blanks with derived texture"). The picture's edges are black
  // (its vignette), so a mirror of them would be black too: the stone comes from a plain patch left of the rays and
  // fades into black towards the picture, as the picture fades into its own edge. It is taken from what has shown so
  // far, so it lights up with the stone.
  private around = document.createElement("canvas");
  private src: ImageData | null = null;
  private out: ImageData | null = null;
  private asked = 0;
  private got = 0;
  private shown = 0;
  private timer = 0;
  private gone = false;

  constructor(files: Files) {
    Object.assign(this.el.style, { position: "absolute", inset: "0", background: "#000", zIndex: "30", display: "flex", alignItems: "center", justifyContent: "center", transition: "opacity .4s linear" });
    this.el.dataset.el = "loadingScreen";
    Object.assign(this.canvas.style, { position: "relative", maxWidth: "100%", maxHeight: "100%", objectFit: "contain", width: "100%", height: "100%" });
    Object.assign(this.around.style, { position: "absolute", inset: "0", width: "100%", height: "100%", filter: "blur(1px)", opacity: "0.7" });
    this.el.append(this.around, this.canvas);
    // The picture in the page's language where the owner's installers differ (lang/<locale>/gui/loading.png).
    void ownLanguage(files, "gui/loading.png")
      .then(async (b) => {
        if (!b || this.gone) return;
        const bmp = await createImageBitmap(new Blob([b as BlobPart], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
        this.canvas.width = bmp.width;
        this.canvas.height = bmp.height;
        const g = this.canvas.getContext("2d", { willReadFrequently: true });
        if (!g) return;
        this.src = pixelsOf(bmp) ?? (g.drawImage(bmp, 0, 0), g.getImageData(0, 0, bmp.width, bmp.height));
        this.out = g.createImageData(bmp.width, bmp.height);
        // (Opaque black where nothing has shown yet.)
        for (let i = 3; i < this.out.data.length; i += 4) this.out.data[i] = 255;
        this.draw();
      })
      .catch(() => undefined);
    this.timer = window.setInterval(() => this.draw(), 500);
  }

  /** A file the game waits for: counted into the share loaded. */
  track<T>(p: Promise<T>): Promise<T> {
    if (this.gone) return p;
    this.asked++;
    return p.finally(() => this.got++);
  }

  private draw() {
    const s = this.src;
    const o = this.out;
    const g = this.canvas.getContext("2d");
    if (!s || !o || !g || this.gone) return;
    // Never back: the share only grows (more files asked for would lower it).
    this.shown = Math.max(this.shown, this.asked ? this.got / this.asked : 0);
    const line = Math.max(0, Math.min(255, 255 - Math.round(this.shown * 255)));
    const a = s.data;
    const d = o.data;
    for (let i = 0; i < a.length; i += 4) {
      const alpha = a[i + 3];
      if (alpha >= line) (d[i] = a[i]), (d[i + 1] = a[i + 1]), (d[i + 2] = a[i + 2]);
      else if (alpha + 1 >= line) (d[i] = a[i] >> 1), (d[i + 1] = a[i + 1] >> 1), (d[i + 2] = a[i + 2] >> 1);
    }
    g.putImageData(o, 0, 0);
    this.surround();
  }

  private surround() {
    const pic = this.canvas;
    const w = pic.width;
    const h = pic.height;
    // (Half the screen's pixels: the stone is softened anyway.)
    const W = Math.max(1, Math.round(this.el.clientWidth / 2));
    const H = Math.max(1, Math.round(this.el.clientHeight / 2));
    if (this.around.width !== W || this.around.height !== H) Object.assign(this.around, { width: W, height: H });
    const g = this.around.getContext("2d");
    if (!g || !w || !h) return;
    const k = Math.min(W / w, H / h);
    const pw = w * k;
    const ph = h * k;
    const left = (W - pw) / 2;
    const top = (H - ph) / 2;
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    if (left < 1 && top < 1) return;
    // The patch: plain stone between the picture's left edge and its rays (on the 800 x 600 picture), its light made
    // even (the picture darkens towards its edges, which tiled would repeat as a pattern), laid as bricks.
    const tile = this.stone(Math.round((w * 60) / 800), Math.round((h * 300) / 600), Math.round((w * 180) / 800), Math.round((h * 220) / 600));
    if (!tile) return;
    const tw = tile.width * k;
    const th = tile.height * k;
    const y0 = top - Math.ceil(top / th) * th;
    for (let y = y0, j = 0; y < H; y += th, j++)
      for (let x = left - Math.ceil(left / tw + 1) * tw + (j & 1 ? tw / 2 : 0); x < W; x += tw) g.drawImage(tile, x, y, tw, th);
    // Into black towards the picture (a fifth of its size), where its own edge is black.
    const fade = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
      const f = g.createLinearGradient(x0, y0, x1, y1);
      f.addColorStop(0, "rgba(0,0,0,1)");
      f.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = f;
      g.fillRect(rx, ry, rw, rh);
    };
    const r = Math.min(pw, ph) / 5;
    if (left >= 1) {
      fade(left, 0, left - r, 0, left - r, 0, r, H);
      fade(left + pw, 0, left + pw + r, 0, left + pw, 0, r, H);
    }
    if (top >= 1) {
      fade(0, top, 0, top - r, 0, top - r, W, r);
      fade(0, top + ph, 0, top + ph + r, 0, top + ph, W, r);
    }
    g.drawImage(pic, left, top, pw, ph);
  }

  private patch = document.createElement("canvas");
  private stone(x: number, y: number, w: number, h: number): HTMLCanvasElement | null {
    const o = this.out;
    if (!o) return null;
    const c = this.patch;
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.putImageData(o, -x, -y, x, y, w, h);
    const px = g.getImageData(0, 0, w, h);
    // The light at large: the patch shrunk to a few pixels and drawn back up smoothly.
    const n = 6;
    const small = document.createElement("canvas");
    Object.assign(small, { width: n, height: n });
    small.getContext("2d")!.drawImage(c, 0, 0, n, n);
    g.imageSmoothingEnabled = true;
    g.drawImage(small, 0, 0, w, h);
    const low = g.getImageData(0, 0, w, h).data;
    const d = px.data;
    const lum = (a: Uint8ClampedArray, i: number) => 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2];
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += lum(d, i);
    const mean = sum / (d.length / 4);
    for (let i = 0; i < d.length; i += 4) {
      const f = Math.min(4, mean / Math.max(2, lum(low, i)));
      d[i] *= f;
      d[i + 1] *= f;
      d[i + 2] *= f;
      d[i + 3] = 255;
    }
    g.putImageData(px, 0, 0);
    return c;
  }

  /** Loaded: the whole picture once, then the game fades in under it. */
  done() {
    if (this.gone) return;
    this.shown = 1;
    this.draw();
    this.gone = true;
    clearInterval(this.timer);
    this.el.style.opacity = "0";
    this.el.style.pointerEvents = "none";
    window.setTimeout(() => this.el.remove(), 450);
  }

  get open(): boolean {
    return !this.gone;
  }
}
