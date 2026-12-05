import assert from "node:assert/strict";
import { test } from "node:test";
import { canDraw, parseKft } from "../src/view/kft.ts";
import { installedLocales, loadLmsg } from "../src/view/story.ts";

// The Russian installer (GOG 2.1.1.10, russian): its fonts keep the 224 slots of the others (code - 32 for 0x20..0xFF)
// with Windows-1251's letters drawn in them; its messages.txt and story texts are Windows-1251.

/** A font as the installers' are laid out: one glyph per code 0x20..0xFF, each a single pixel. */
function font(): Uint8Array {
  const glyphs = 224;
  const b = new Uint8Array(16 + 512 + glyphs * 12 + glyphs * 3 + glyphs * glyphs);
  const v = new DataView(b.buffer);
  v.setInt32(0, 20, true), v.setInt32(4, 24, true), v.setInt32(8, glyphs, true), v.setInt32(12, glyphs, true);
  for (let c = 0; c < 256; c++) v.setInt16(16 + c * 2, c >= 0x20 ? c - 0x20 : -1, true);
  for (let g = 0; g < glyphs; g++) v.setInt32(528 + g * 12, 8, true), v.setInt32(528 + g * 12 + 4, 1, true), v.setInt32(528 + g * 12 + 8, g, true);
  return b;
}

test("a Russian installer's font draws Cyrillic, a Polish one its letters, and a western one doesn't pretend to", () => {
  const ru = parseKft(font(), 1251)!;
  const pl = parseKft(font(), 1250)!;
  assert.ok(canDraw(pl, "Łódź, żółć"));
  assert.ok(!canDraw(pl, "Новая"));
  const west = parseKft(font())!;
  assert.ok(canDraw(ru, "Новая игра"));
  assert.ok(canDraw(ru, "Ёлка, ёж — «Диглы» №1"));
  assert.ok(canDraw(ru, "Diggles 2"));
  // Its 0xC0..0xFF hold Cyrillic, so a Latin-1 letter there would draw the wrong shape: refused instead.
  assert.ok(!canDraw(ru, "Größe"));
  assert.ok(canDraw(west, "Größe"));
  assert.ok(!canDraw(west, "Новая игра"));
});

test("the Russian installer's messages.txt reads as Windows-1251, and its story makes it an installed language", async () => {
  // `ru "Нет работы %1 сек."` in Windows-1251.
  const cp1251 = (s: string) => Uint8Array.from([...s].map((ch) => { const u = ch.charCodeAt(0); return u >= 0x410 && u <= 0x44f ? u - 0x410 + 0xc0 : u; }));
  // Its keys are German in Windows-1252 ("Ernährung", ä = 0xE4), whatever the installer's own code page.
  const table = cp1251('## "NoJob"\nen "No work %1 sec."\nde "Keine Arbeit %1 Sek."\nru "Нет работы %1 сек."\n## "Ern\u00e4hrung"\nru "Сытость"\n');
  const files = async (p: string) => (p === "data/messages.txt" ? table : p === "data/scripts/text/sequences/urwald_ru.txt" ? new Uint8Array(1) : null);
  const m = await loadLmsg(files);
  assert.equal(m.get("NoJob")?.ru, "Нет работы %1 сек.");
  assert.equal(m.get("NoJob")?.de, "Keine Arbeit %1 Sek.");
  assert.equal(m.get("Ernährung")?.ru, "Сытость");
  assert.deepEqual(await installedLocales(files), ["ru"]);
});
