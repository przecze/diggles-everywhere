// Styles made in code, inside the page's Content-Security-Policy (securityHeaders.ts: no 'unsafe-inline' since
// 2026-11-25): no <style> element and no style="…" attribute in markup, only CSSOM (a constructed sheet, el.style.x).

const added = new WeakMap<Document, Set<string>>();
/** A stylesheet made in code, for `doc` (another document: the catalog's frames), once per `key`. */
export function addCss(css: string, key: string, doc: Document = document) {
  const seen = added.get(doc) ?? new Set();
  added.set(doc, seen);
  if (seen.has(key)) return;
  seen.add(key);
  const sheet = new (doc.defaultView ?? window).CSSStyleSheet();
  sheet.replaceSync(css);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
}

/** What the markup holds as data, set in code: `data-w="40"` a width in percent (a bar's fill), `data-color` a text
 *  colour (a newsticker line's). Call it on what was just filled with innerHTML. */
export function applyStyles(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("[data-w]").forEach((e) => (e.style.width = `${Number(e.dataset.w) || 0}%`));
  root.querySelectorAll<HTMLElement>("[data-color]").forEach((e) => (e.style.color = e.dataset.color!));
}
