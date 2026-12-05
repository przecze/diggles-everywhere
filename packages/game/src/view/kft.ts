// The original's text fonts (data/gui/fonts/*.kft; docs/engine-re.md "The HUD's fonts", Diggles-Unity KftFont.cs):
// pre-rendered bitmap fonts, each glyph a sparse list of pixels with 4-bit alpha, drawn pixel for pixel. The files:
// header `int lineHeight, lineStep, glyphCount, pointCount`; `short charToGlyph[256]` (-1: none; the characters are
// Windows-1252's); per glyph `int advance, pointCount, firstPoint`; per point `sbyte x, sbyte y, byte alpha` (y
// negative above the baseline, alpha 0..15); then glyphCount² signed kerning bytes.
//
// The installer's fonts know western Europe's letters only. A letter they lack (Polish ą ć ę ł ń ś ź ż...) is put
// together from the font's own pieces: the plain letter with the font's accent over it (´ ¨ ^ ~ `, the middle dot for
// a dot above), its cedilla turned round for an ogonek, a stroke through l. The Polish and Russian installers' fonts
// have the same 224 slots with their own code page's letters drawn in them (Windows-1250: ą at 0xB9, ł at 0xB3...;
// Windows-1251: А..я over 0xC0..0xFF): `codepage` reads them so.

export interface Kft {
  lineHeight: number;
  lineStep: number;
  glyphs: number;
  /** A character's glyph by its Windows-1252 code, -1 for none. */
  glyphOf: Int16Array;
  advance: Int32Array;
  count: Int32Array;
  first: Int32Array;
  /** Three bytes a point: x, y (signed), alpha (0..15). */
  points: Uint8Array;
  kerning: Int8Array;
  /** The Windows code page its slots are in: 1252 (western), 1250 (the Polish installer's), 1251 (the Russian one's). */
  codepage: number;
}

export function parseKft(bytes: Uint8Array, codepage = 1252): Kft | null {
  if (bytes.length < 16 + 512) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lineHeight = v.getInt32(0, true);
  const lineStep = v.getInt32(4, true);
  const glyphs = v.getInt32(8, true);
  const points = v.getInt32(12, true);
  if (glyphs <= 0 || glyphs > 4096 || points < 0 || 16 + 512 + glyphs * 12 + points * 3 > bytes.length) return null;
  const glyphOf = new Int16Array(256);
  for (let i = 0; i < 256; i++) glyphOf[i] = v.getInt16(16 + i * 2, true);
  let o = 16 + 512;
  const advance = new Int32Array(glyphs);
  const count = new Int32Array(glyphs);
  const first = new Int32Array(glyphs);
  for (let g = 0; g < glyphs; g++, o += 12) (advance[g] = v.getInt32(o, true)), (count[g] = v.getInt32(o + 4, true)), (first[g] = v.getInt32(o + 8, true));
  const pts = bytes.subarray(o, o + points * 3);
  o += points * 3;
  const kerning = new Int8Array(glyphs * glyphs);
  if (o + glyphs * glyphs <= bytes.length) kerning.set(new Int8Array(bytes.buffer, bytes.byteOffset + o, glyphs * glyphs));
  return { lineHeight, lineStep, glyphs, glyphOf, advance, count, first, points: pts, kerning, codepage };
}

/** The font's own mark for a combining one: its character, and where it goes. */
const MARKS: Record<string, { ch: string; under?: boolean; flip?: boolean }> = {
  "́": { ch: "´" },
  "̀": { ch: "`" },
  "̂": { ch: "^" },
  "̌": { ch: "^" },
  "̃": { ch: "~" },
  "̈": { ch: "¨" },
  "̇": { ch: "·" },
  "̧": { ch: "¸", under: true },
  "̨": { ch: "¸", under: true, flip: true },
};

interface Piece {
  glyph: number;
  /** A mark over (or under) the glyph before it. */
  mark?: { under?: boolean; flip?: boolean };
  /** A stroke through it (ł). */
  stroke?: boolean;
}

/** Each code page's characters by their code (0x20..0xFF; a code the page leaves empty has none). */
const codes = new Map<number, Map<string, number>>();
function codeIn(codepage: number, ch: string): number {
  let m = codes.get(codepage);
  if (!m) {
    m = new Map();
    const dec = new TextDecoder(`windows-${codepage}`);
    for (let c = 0x20; c < 256; c++) {
      const t = dec.decode(Uint8Array.of(c));
      if (t !== "\ufffd" && !m.has(t)) m.set(t, c);
    }
    codes.set(codepage, m);
  }
  return m.get(ch) ?? -1;
}

function glyph(f: Kft, ch: string): number {
  const code = codeIn(f.codepage, ch);
  return code >= 0 ? f.glyphOf[code] : -1;
}

/** The text as the font's glyphs, or null when it has a letter the font can't draw even from its pieces. */
function pieces(f: Kft, text: string): Piece[] | null {
  const out: Piece[] = [];
  for (const ch of text.normalize("NFC")) {
    const g = glyph(f, ch);
    if (g >= 0) {
      out.push({ glyph: g });
      continue;
    }
    if (ch === "ł" || ch === "Ł") {
      const l = glyph(f, ch === "ł" ? "l" : "L");
      if (l < 0) return null;
      out.push({ glyph: l, stroke: true });
      continue;
    }
    const [base, ...marks] = ch.normalize("NFD");
    const b = glyph(f, base);
    if (b < 0 || !marks.length) return null;
    out.push({ glyph: b });
    for (const m of marks) {
      const mk = MARKS[m];
      const mg = mk ? glyph(f, mk.ch) : -1;
      if (!mk || mg < 0) return null;
      out.push({ glyph: mg, mark: { under: mk.under, flip: mk.flip } });
    }
  }
  return out;
}

export const canDraw = (f: Kft, text: string) => pieces(f, text) !== null;

/** A line's width in the font's own pixels (drawLine's less its padding), null when the font can't draw it. */
export function lineWidth(f: Kft, text: string): number | null {
  const ps = pieces(f, text);
  if (!ps) return null;
  let x = 0;
  let prev = -1;
  for (const p of ps) {
    if (p.mark) continue;
    if (prev >= 0) x += f.kerning[prev * f.glyphs + p.glyph];
    x += f.advance[p.glyph];
    prev = p.glyph;
  }
  return x;
}

function bounds(f: Kft, g: number): { x0: number; x1: number; y0: number; y1: number } {
  let x0 = 127, x1 = -128, y0 = 127, y1 = -128;
  for (let k = f.first[g], e = k + f.count[g]; k < e; k++) {
    const x = (f.points[k * 3] << 24) >> 24;
    const y = (f.points[k * 3 + 1] << 24) >> 24;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return f.count[g] ? { x0, x1, y0, y1 } : { x0: 0, x1: 0, y0: 0, y1: 0 };
}

/** Where each pixel of the line goes: [x, y, alpha 0..15] from the line's left end and its baseline. */
function layout(f: Kft, text: string): { px: [number, number, number][]; width: number } | null {
  const ps = pieces(f, text);
  if (!ps) return null;
  const px: [number, number, number][] = [];
  let x = 0;
  let prev = -1;
  let last: { x: number; g: number } | null = null;
  for (const p of ps) {
    const g = p.glyph;
    if (p.mark && last) {
      // Over the letter's ink, a pixel or two clear of its top; under it for a cedilla, to the right for an ogonek.
      const lb = bounds(f, last.g);
      const mb = bounds(f, g);
      const gap = Math.max(1, Math.round(f.lineHeight / 18));
      const mid = last.x + (lb.x0 + lb.x1) / 2 + (p.mark.flip ? (lb.x1 - lb.x0) / 4 : 0);
      const dx = Math.round(mid - (mb.x0 + mb.x1) / 2);
      const dy = p.mark.under ? lb.y1 - mb.y0 + 1 - Math.round(gap / 2) : lb.y0 - mb.y1 - gap;
      for (let k = f.first[g], e = k + f.count[g]; k < e; k++) {
        const gx = (f.points[k * 3] << 24) >> 24;
        const gy = (f.points[k * 3 + 1] << 24) >> 24;
        px.push([dx + (p.mark.flip ? mb.x0 + mb.x1 - gx : gx), dy + gy, f.points[k * 3 + 2]]);
      }
      continue;
    }
    if (prev >= 0) x += f.kerning[prev * f.glyphs + g];
    for (let k = f.first[g], e = k + f.count[g]; k < e; k++) px.push([x + ((f.points[k * 3] << 24) >> 24), (f.points[k * 3 + 1] << 24) >> 24, f.points[k * 3 + 2]]);
    if (p.stroke) {
      // A slanted bar through the stem's middle, as thick as the font's own strokes.
      const b = bounds(f, g);
      const t = Math.max(1, Math.round(f.lineHeight / 14));
      const half = Math.max(2, Math.round((b.y1 - b.y0) / 5));
      const cy = Math.round((b.y0 + b.y1) / 2);
      const cx = x + b.x0 + Math.round((b.x1 - b.x0) * 0.3);
      for (let i = -half; i <= half; i++) for (let k = 0; k < t; k++) px.push([cx + i, cy - Math.round(i * 0.6) + k, 15]);
    }
    last = { x, g };
    x += f.advance[g];
    prev = g;
  }
  return { px, width: x };
}

export interface KftLine {
  /** White with the glyphs' alpha: a mask to colour. */
  canvas: HTMLCanvasElement;
  /** Its size in the font's own pixels; the baseline's row from the top. */
  width: number;
  height: number;
  baseline: number;
}

/** A line of text as a picture (every line of a font the same height, so lines sit on one baseline); null when the
 * font can't draw it. */
export function drawLine(f: Kft, text: string): KftLine | null {
  const l = layout(f, text);
  if (!l) return null;
  // Room over the capitals for an accent, under the baseline for the descenders.
  const top = Math.ceil(f.lineHeight * 1.1);
  const bottom = Math.ceil(f.lineHeight * 0.4);
  const pad = 2;
  const width = Math.max(1, l.width + pad * 2);
  const height = top + bottom;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d");
  if (!c) return null;
  const img = c.createImageData(width, height);
  for (const [x, y, a] of l.px) {
    const X = x + pad;
    const Y = y + top;
    if (X < 0 || Y < 0 || X >= width || Y >= height) continue;
    const i = (Y * width + X) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.max(img.data[i + 3], a * 17);
  }
  c.putImageData(img, 0, 0);
  return { canvas, width, height, baseline: top };
}
