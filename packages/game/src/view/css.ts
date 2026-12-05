// A stylesheet made in code, once per key: a constructed sheet (CSSOM), not a <style> element. The page's
// Content-Security-Policy allows no inline style (packages/client/securityHeaders.ts, since 2026-11-25); CSSOM is
// outside it. (The platform's own is client/src/html.ts addCss; a game doesn't import the platform's page code.)
const added = new Set<string>();
export function adoptCss(css: string, key: string) {
  if (added.has(key)) return;
  added.add(key);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
