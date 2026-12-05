// The ☰ menu as one panel of icons (the owner: the list with More… and a long Settings page was
// "cluttered, spaghettified"): what a player reaches for in two rows of tiles (the game's options,
// the layout, sound, full screen; chat, my notes, how-to, settings), the owner's tools in a row of
// their own under a gold rule, and a status line naming the tile under the finger or mouse, as the
// original's status bar names its buttons. The faces are the original's button art where it has one
// (../icons.ts). The tiles press the list's own buttons, which keep their wiring and stay the menu
// with EXTRAS iconMenu off (the classic interface too).
import { tr, lang, LANGS } from "../i18n/index.ts";
import { extra, onSettings } from "../settings.ts";
import { onMenuOpen, restartGame } from "./pageMenu.ts";
import { coopGame, hasRooms } from "../game.ts";
import { toggleLayouts, toggleThumbs } from "./layouts.ts";
import { turnScreen } from "../fullscreen.ts";
import { currentLayout } from "../screen.ts";
import { isMuted, setMuted } from "../audio.ts";
import { applyLanguage } from "./settingsWindow.ts";
import { previewSlug } from "../previewBuild.ts";
import { closeMenuViews } from "./layers.ts";
import { offlineProgress, onOfflineProgress } from "../offline.ts";
import { pageWindow, type PageWindow } from "./look.ts";
import { applyIcons } from "../icons.ts";
import { track } from "../usage.ts";
import { isOffline, onNetChange } from "../netState.ts";

interface Tile {
  key: string;
  ico: string;
  name: () => string;
  act: () => void;
  shown?: () => boolean;
  /** The menu stays open (a switch: its new state shows on the tile and the status line). */
  keep?: boolean;
  badge?: () => string;
  /** What the tile does, for the tooltip and the status line (else the list button's own title). */
  help?: () => string;
  /** Needs the server: greyed while offline, a press saying why (online.ts). */
  net?: true;
}

const $ = (id: string) => document.getElementById(id);
const press = (id: string) => () => $(id)?.click();
const there = (id: string) => () => !!$(id) && !$(id)!.hidden;
// (A control the page doesn't have counts as hidden: a build without the platform's tools has none of these.)
const owner = () => there("fbAdmin")();
const helpOf = (id: string) => () => $(id)?.title ?? "";
const explain = (t: Tile) => {
  const h = t.help?.() ?? "";
  const said = h && h !== t.name() ? `${t.name()}: ${h}` : t.name();
  return t.net && isOffline() && extra("netStatus") ? `${said} (${tr("needs a connection: you're offline")})` : said;
};

/**
 * The language: one tile showing the one in use, a tap opens the picker (the owner, 2026-10-27: "one language button
 * shows current, opens picker on tap"), each named in its own language as language pickers are.
 */
const LANG_TILE: Tile = { key: "lang", ico: "lang", name: () => LANGS.find(([l]) => l === lang())?.[1] ?? "English", act: () => openLanguages(), help: () => tr("Switch the game's language") };
let langWin: PageWindow | null = null;
function openLanguages() {
  if (langWin) return langWin.close();
  langWin = pageWindow(
    "langPanel",
    tr("Language"),
    `<div class="langList">${LANGS.map(([l, name]) => `<button type="button" class="langPick${l === lang() ? " on" : ""}" data-lang="${l}" aria-pressed="${l === lang()}"><b>${l.toUpperCase()}</b>${name}</button>`).join("")}</div>`,
    { onClose: () => (langWin = null) },
  );
  langWin.box.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((b) => b.addEventListener("click", () => (applyLanguage(b.dataset.lang as (typeof LANGS)[number][0]), langWin?.close())));
}

/**
 * ☰ → Play (the owner, 2026-10-27, instead of the Tools list): jumps to the main menu, multiplayer, the Matrix, the
 * Roadmap and a replay (the More list's links), each a tile.
 */
let playWin: PageWindow | null = null;
const JUMPS: [id: string, ico: string, name: () => string][] = [
  ["navMenu", "home", () => tr("Main menu")],
  // A single-player game has no multiplayer to jump to (the owner, 2026-11-08: "remove the multiplayer buttons"); a
  // co-op one has its rooms, as "Play together".
  ...(hasRooms() ? ([["navLobby", "chat", () => (coopGame() ? tr("Play together") : tr("Multiplayer"))]] as [string, string, () => string][]) : []),
  ["navMatrix", "catalog", () => tr("Matrix")],
  ["navRoadmap", "notes", () => tr("Roadmap")],
];
function openPlay() {
  if (playWin) return playWin.close();
  playWin = pageWindow(
    "playPanel",
    tr("Play"),
    `<div class="playJumps">${JUMPS.filter(([id]) => $(id)).map(([id, ico, name]) => `<div class="cell"><button type="button" class="tile" data-go="${id}" data-ico="${ico}">${name()}</button><span class="cap">${name()}</span></div>`).join("")}</div>`,
    { onClose: () => (playWin = null) },
  );
  applyIcons(playWin.box);
  playWin.box.querySelectorAll<HTMLElement>("[data-go]").forEach((b) =>
    b.addEventListener("click", () => {
      playWin?.close();
      closeMenuViews();
      $(b.dataset.go!)?.click();
    }),
  );
}

const PLAY: Tile[] = [
  { key: "play", ico: "play", name: () => tr("Play"), act: () => openPlay(), help: () => tr("Jump to the main menu, multiplayer, the Matrix or the Roadmap") },
  { key: "options", ico: "sysopt", name: () => $("menuSysOptions")?.textContent?.trim() || tr("Game options"), act: press("menuSysOptions"), shown: there("menuSysOptions"), help: helpOf("menuSysOptions") },
  // Restarting (the owner, 2026-11-08: "floating hamburger -> restart the game -> confirmation dialog").
  { key: "restart", ico: "new", name: () => tr("Restart the game"), act: () => restartGame()?.(), shown: () => !!restartGame(), help: () => tr("Start the game over from the beginning (asks first)") },
  { key: "seats", ico: "give", name: () => tr("Players"), act: press("menuSeats"), shown: there("menuSeats") },
  // A phone: one tap turns the game (the owner, 2026-10-25: no picker for it), and held sideways a small choice of thumbs. A
  // computer keeps the pictures of every layout.
  { key: "rotate", ico: "turn", name: () => tr("Rotate"), act: () => void turnScreen(), shown: () => touchNow(), help: () => tr("Turn the game between upright and sideways") },
  { key: "thumbs", ico: "layout", name: () => tr("One-handed"), act: () => toggleThumbs(), shown: () => touchNow() && currentLayout().kind === "phone", help: () => tr("Held sideways: both hands, or one thumb, left or right") },
  { key: "layout", ico: "layout", name: () => tr("Layouts"), act: () => toggleLayouts(), shown: () => !touchNow(), help: () => tr("Switch the layout: desktop, phone, upright, one-handed") },
  { key: "sound", ico: "sound", name: () => (isMuted() ? tr("Sound: off") : tr("Sound: on")), act: () => setMuted(!isMuted()), keep: true, help: () => tr("Mute or unmute the game's music and sounds") },
  { key: "full", ico: "full", name: () => tr("Full screen"), act: press("menuFull"), shown: there("menuFull"), help: () => tr("The game fills the whole screen; press again to leave") },
  // The whole game onto this device (2026-10-27: "easier to find"; it was in Settings and the dev list only), its
  // badge how far a download is that goes on while playing.
  { key: "offline", ico: "down", name: () => tr("Play offline"), act: press("offline"), shown: () => "caches" in window, badge: offlineProgress, help: helpOf("offline") },
  LANG_TILE,
  { key: "settings", ico: "gear", name: () => tr("Settings"), act: press("options"), help: helpOf("options") },
];

// i18n-ok (the owner's own tools)
const OWNER: Tile[] = [
];

/** A touch screen (the phone's tiles), not a mouse. */
const touchNow = () => matchMedia("(pointer: coarse)").matches || currentLayout().touch;

let root: HTMLElement | null = null;
let status: HTMLElement | null = null;

/** The status line: the tile's name, else the build. */
function say(text?: string) {
  if (status) status.textContent = text ?? `${isOffline() && extra("netStatus") ? `${tr("Offline")} · ` : ""}${previewSlug ? `⎇ ${previewSlug} · ` : ""}${$("menuVersion")?.textContent ?? ""}`; // i18n-ok
}

function tiles(list: Tile[]): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "iconGrid";
  for (const t of list) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tile";
    b.dataset.ico = t.ico;
    b.dataset.key = t.key;
    if (t.keep) b.dataset.keep = "";
    if (t.net) b.dataset.net = "";
    b.addEventListener("pointerenter", () => say(explain(t)));
    b.addEventListener("pointerleave", () => say());
    b.addEventListener("focus", () => say(explain(t)));
    b.addEventListener("click", () => {
      // Counted (`agent.py usage`): which ☰ tiles are really used, so unused ones can go.
      track(`tile:${t.key}`);
      // A ☰ item takes the place of the menu view open (chrome/layers.ts): a game window (System Options) is then not under it.
      if (!t.keep) closeMenuViews();
      t.act();
      if (t.keep) (refresh(), say(explain(t)));
    });
    // The name under the tile (the owner, 2026-10-24: "I have no idea what they mean").
    const cell = document.createElement("div");
    cell.className = "cell";
    const cap = document.createElement("span");
    cap.className = "cap";
    cell.append(b, cap);
    grid.append(cell);
  }
  return grid;
}

/** The tiles' state as the menu opens: which apply here, the switches' faces, the counts. */
function refresh() {
  if (!root) return;
  for (const t of [...PLAY, ...OWNER]) {
    const b = root.querySelector<HTMLButtonElement>(`[data-key="${t.key}"]`);
    if (!b) continue;
    b.parentElement!.hidden = t.shown ? !t.shown() : false;
    const name = t.name();
    b.nextElementSibling!.textContent = name;
    b.title = explain(t);
    b.setAttribute("aria-label", name);
    if (t.key === "sound") (b.dataset.glyph = "♪"), isMuted() ? (b.dataset.off = "") : delete b.dataset.off;
    if (t.key === "lang") b.dataset.glyph = lang().toUpperCase();
    const n = t.badge?.() ?? "";
    b.dataset.badge = n;
    b.classList.toggle("badged", !!n);
  }
  const own = owner() || there("menuBackOwner")();
  root.querySelector<HTMLElement>(".ownerRule")!.hidden = !own;
  root.querySelector<HTMLElement>(".iconOwner")!.hidden = !own;
  root.querySelector<HTMLElement>(".iconBlocks")!.classList.toggle("withOwner", own);
  // (The Tools list stays the classic menu's: ☰ → Play has its jumps here.)
  const list = $("menuMoreList");
  if (list) list.hidden = true;
  say();
}

function show() {
  const on = extra("iconMenu");
  $("toolbar")?.classList.toggle("icons", on);
  if (root) root.hidden = !on;
}

export function setupIconMenu() {
  const menu = $("toolbar");
  if (!menu) return;
  root = document.createElement("div");
  root.id = "iconMenu";
  const blocks = document.createElement("div");
  blocks.className = "iconBlocks";
  const play = document.createElement("div");
  play.className = "iconPlay";
  play.append(tiles(PLAY));
  const own = document.createElement("div");
  own.className = "iconOwner";
  // (The owner's own tools stay English: no translation, and tools/i18n/coverage.ts doesn't count them.)
  own.dataset.noI18n = "";
  const rule = document.createElement("div");
  rule.className = "ownerRule";
  rule.textContent = "Owner"; // i18n-ok (the owner's own tools)
  own.append(rule, tiles(OWNER));
  blocks.append(play, own);
  const line = document.createElement("div");
  line.className = "iconStatus";
  status = document.createElement("span");
  const reload = document.createElement("button");
  reload.type = "button";
  reload.dataset.ico = "swap";
  reload.title = tr("Reload (the game is kept)");
  reload.addEventListener("pointerenter", () => say(reload.title));
  reload.addEventListener("pointerleave", () => say());
  reload.addEventListener("click", press("menuReload"));
  line.append(status, reload);
  root.append(blocks, line);
  menu.prepend(root);
  show();
  onSettings(show);
  onMenuOpen(() => extra("iconMenu") && refresh());
  // (The download's badge moving while the menu is open.)
  onOfflineProgress(() => root && extra("iconMenu") && refresh());
  onNetChange(() => root && extra("iconMenu") && refresh());
}
