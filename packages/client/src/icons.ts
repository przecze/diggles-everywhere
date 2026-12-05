/**
 * Icons for the page's own HTML buttons (lobby, chat, My notes, the ☰ panels...): a picture, not a word
 * (docs/ui-principles.md: icons, not text). A button says which with `data-ico="ok"`; its words move to the
 * tooltip and aria-label (they stay translated). The face is the owner's button art when it is there
 * (/res/icons/<name>.png, the asset-loader slot: an up and a pressed face side by side), else a gold glyph
 * on the page's brown.
 */
const GLYPH: Record<string, string> = { ok: "✓", cancel: "✕", prev: "‹", next: "›", swap: "⟳", give: "🤝", up: "▲", down: "▼", never: "✕", pin: "📌", copy: "📋", mic: "🎤", play: "▶", pause: "⏸", bell: "🔔", eye: "👁", save: "💾", undo: "↶", pencil: "✎", mail: "✉", sysopt: "⚙", layout: "⟲", sound: "♪", full: "⛶", chat: "💬", notes: "📜", help: "?", gear: "⚙", review: "✉", admin: "⚑", lang: "EN", catalog: "▦", branch: "⎇", ledger: "$", dev: "⚒", turn: "⟳", load: "📂", new: "✚", lobby: "👥", matrix: "▤", replay: "⏯", offline: "⇩", install: "⊕", invite: "✉", device: "📱", point: "☝", upload: "⇧", speed: "⏩", home: "⌂" };

/**
 * What deletes or gives up something for good (the downloaded files, a game left, an address): never the cancel sign,
 * which closes windows and changes nothing (the owner, 2026-10-27: "a button that looks like it dismisses the dialogue
 * removed the files"). It keeps its words, after a bin, in a red-brown of its own, apart from the window's own buttons.
 */
const REMOVE_GLYPH = "🗑";

/** Which icons the owner's files have art for (null: not looked yet). */
let artIndex: Promise<Set<string>> | null = null;
function art(): Promise<Set<string>> {
  artIndex ??= fetch("/res-index")
    .then((r) => (r.ok ? r.json() : []))
    .then((list: { name: string }[]) => list.map((f) => f.name))
    .then((names) => new Set(names.filter((n) => /^icons\/[\w-]+\.png$/i.test(n)).map((n) => n.slice(6, -4).toLowerCase())))
    .catch(() => new Set<string>());
  return artIndex;
}

/** Turns every `button[data-ico]` under `root` (not yet done) into its icon. */
export function applyIcons(root: ParentNode = document) {
  for (const b of root.querySelectorAll<HTMLButtonElement>("button[data-ico]:not(.ico):not(.removeBtn)")) {
    const name = b.dataset.ico!;
    if (name === "remove") {
      b.classList.add("removeBtn");
      b.dataset.glyph = REMOVE_GLYPH;
      if (!b.textContent?.trim() && b.title) b.textContent = b.title;
      continue;
    }
    if (!GLYPH[name]) continue;
    b.classList.add("ico");
    const words = b.textContent?.trim();
    if (words) {
      b.title ||= words;
      b.textContent = "";
    }
    if (!b.getAttribute("aria-label") && b.title) b.setAttribute("aria-label", b.title);
    b.dataset.glyph ||= GLYPH[name];
    b.classList.add("glyph");
    void art().then((have) => {
      if (!have.has(name)) return;
      const img = new Image();
      img.onload = () => {
        // Two faces side by side: up, then pressed.
        const w = Math.round(img.naturalWidth / 2);
        const c = document.createElement("canvas");
        c.width = w;
        c.height = img.naturalHeight;
        const g = c.getContext("2d")!;
        const face = (i: number) => (g.clearRect(0, 0, w, c.height), g.drawImage(img, -i * w, 0), `url(${c.toDataURL()})`);
        b.style.setProperty("--ico-up", face(0));
        b.style.setProperty("--ico-down", face(1));
        b.style.setProperty("--ico-w", String(w));
        b.style.setProperty("--ico-h", String(img.naturalHeight));
        b.classList.replace("glyph", "art");
      };
      img.src = `/res/icons%2F${name}.png`;
    });
  }
}

/** Watches the page: panels build their buttons whenever they open. */
export function watchIcons() {
  applyIcons();
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => ((queued = false), applyIcons()));
  }).observe(document.body, { childList: true, subtree: true });
}

/**
 * The panels' surface: the owner's panel texture (/res/ui/panel.png) behind every panel of ours, as the
 * original's windows have theirs; without it the page's brown (style.css). html.framed turns on the
 * framed look in panels.css.
 */
export async function installFrame() {
  const have = await fetch("/res-index")
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  if (!(have as { name: string }[]).some((f) => f.name.toLowerCase() === "ui/panel.png")) return;
  document.documentElement.style.setProperty("--menu-bg", "url(/res/ui%2Fpanel.png)");
  document.documentElement.classList.add("framed");
}
