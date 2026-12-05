// The player's settings, kept in this browser (☰ → Settings, chrome/settingsWindow.ts).
//
// The rule from the remake this base came from: the original game's interface is the default, and every
// addition of ours beyond it is an EXTRA with its own switch, checked with `extra(key)`, so the classic
// interface stays one click away ("classic" turns all of them off at once). EXTRAS defines each once (its
// switch, name, area, help, default); add a game's own additions to the table the same way.
import type { Layout } from "@app/kit";

/** Player settings; the additions' switches (EXTRAS) are settings too, by their keys. */
export interface Settings extends Record<Extra, boolean> {
  /** Settings' version (bump with a migration below when a meaning changes). */
  v: number;
  /** The classic interface: every addition of ours beyond the original off at once (each also has its own switch). */
  classic: boolean;
  /** Touch layout (big targets, the round corner buttons): "auto" on touch screens. */
  touchLayout: "auto" | "on" | "off";
  /** A layout to use instead of the one the device suggests ("auto"): Layouts… and Turn the screen set it for the page. */
  layout: "auto" | Layout["kind"];
  /** Touch screens: everything used in play within reach of one thumb ("left" / "right"). */
  oneHand: "off" | "left" | "right";
  /** The interface's language ("auto": the player invite's, else the browser's). */
  language: "auto" | import("./i18n/languages.ts").Lang;
  /** Single player: how fast the game's clock runs (1 normal). */
  speed: number;
}

/** Where an addition acts, in the order the Additions window lists its boxes. */
// i18n-keys (the Additions window shows them through `tr`)
export const AREAS = ["Chat", "Feedback", "Game consoles", "Load Game", "Main menu", "Menu", "Multiplayer", "Play", "Everywhere"] as const;

export interface ExtraDef {
  /** Its short name, as the original's options name their switches ("Show Move Path"). */
  name: string;
  area: (typeof AREAS)[number];
  /** What it does, against what the original does (the Additions window's status line). */
  help: string;
  /** Its default (on unless said). */
  on?: boolean;
  /** The owner's alone (the owner, 2026-10-25: pointing in Feedback): a player neither lists it nor gets it. */
  ownerOnly?: boolean;
  /** It acts only on a touch screen (a mouse-only device doesn't list it). */
  touchOnly?: boolean;
}

/**
 * The interface additions beyond the original, defined once: the key is its switch (a setting, read with
 * `extra(key)`; "classic" turns them all off), the rest is how the Additions window shows it.
 */
// i18n-keys (the Additions window shows them through `tr`)
export const EXTRAS = {
  padPrompts: { name: "Controller prompts", area: "Game consoles", help: "Game consoles (a PlayStation's browser, ?pad=1): a bar of what the controller's buttons do along the foot of the screen, and each button's glyph beside the on-screen button it presses" },
  asyncGames: { name: "Games with friends while away", area: "Multiplayer", help: "Multiplayer: play with friends while away (what happened since you were here, Your games)" },
  coopEyes: { name: "The other player's view", area: "Multiplayer", help: "A shared colony: a frame on the map and over the game around what each other player looks at, with their name (off the screen: their name at the edge toward it; a tap goes there)" },
  coopChat: { name: "Chat with the other players", area: "Multiplayer", help: "A shared colony: a quiet line under the newsticker (who is typing, the newest words), a tap on it or on the newsticker (on a computer ~) opens the conversation with the newsticker's lines and the game's updates among the words, reactions, the game's picture in a tap" },
  coopNews: { name: "The other player's doings", area: "Multiplayer", help: "A shared colony: the newsticker says what another player just had done (rock marked, a building set up, a product ordered), and what happened while you were away is listed when you come back" },
  installPrompt: { name: "Install card", area: "Main menu", help: "Main menu: a card offers to install the game on the home screen (on an iPhone, how), and the ☰ menu keeps the item" },
  keepMusic: { name: "Music in the background", area: "Everywhere", on: false, help: "Keep the music playing in the background (else it pauses when you switch apps or take a call)" },
  layoutSwitcher: { name: "Layout previews", area: "Menu", help: "Menu: Layouts…, small previews of the current screen in each layout (upright, sideways, one-handed) to switch with a tap" },
  iconMenu: { name: "Icon tiles", area: "Menu", help: "Menu: ☰ as one panel of icons (else the list of words)" },
  menuViews: { name: "Views over the game", area: "Menu", help: "Menu: what ☰ opens that isn't the game comes up over the game with a tick back to it (off: each is its own page, the game reloads after)" },
  importSaves: { name: "Import the original's saves", area: "Load Game", help: "Load Game: import a saved game of the original and play it on here" },
  speedBar: { name: "Speed buttons", area: "Play", on: false, help: "Play: pause and speed buttons over the game (on a phone folded into one button that shows the current speed; a tap opens the three)" },
  statusLine: { name: "Status line", area: "Play", on: false, help: "Play: a line under the game with the time played and the game's own summary (for the jungle: gnomes and food)" },
  orderPing: { name: "A ring where an order goes", area: "Play", help: "Play: a short ring where you tapped, so you see the gnomes took the order (walk, dig, pick up...)" },
  controlsHelp: { name: "Controls explained", area: "Play", help: "Play: the quest book lists the controls under the quests" },
  holdInfo: { name: "Hold for what's there", area: "Play", help: "Play: a finger held still on the map or on an icon shows what the desktop's status line says there (a gnome's name, job and needs, a box's building, a book's title, a product's materials and what inventing it needs), with the orders it can give there as icons; off: a held finger gives the second order (Alt) and takes one off a product" },
  holdTilt: { name: "Hold and drag to turn the view", area: "Play", help: "Play: a finger held still on the map, then dragged, turns the view angle (arrows show while it does; the original's Ctrl + move)" },
  pinchZoom: { name: "Pinch to zoom", area: "Play", help: "Play: two fingers on the map zoom the view in and out, besides the + and − buttons (the original has the mouse wheel)" },
  dragPan: { name: "Drag the map with the mouse", area: "Play", on: false, help: "Play: dragging with the mouse's left button moves the view (the original draws a frame to select several gnomes; its middle button and the arrow keys move the view)" },
  doingLine: { name: "What the selected gnome is doing", area: "Play", on: false, help: "Play: the selected gnome's line under its name also says what it is doing and what it carries (the original says only working time or leisure time)" },
  wasdCamera: { name: "W A S D move the view", area: "Play", help: "Play: the W, A, S and D keys move the view as the arrow keys do (the original has only the arrows)" },
  gnomeStep: { name: "Step through gnomes and buildings", area: "Play", help: "Play, on a phone: arrows either side of the selected gnome's or building's name (and a swipe across it) go to the previous or next one and bring the view to it; a tap on a name in the list brings the view there too (the original: F8 centres the gnome)" },
  stockBar: { name: "Counts over the game", area: "Play", on: false, help: "Play: how many of each material and how many gnomes, in a bar at the top left (the original shows none)" },
  netStatus: { name: "Connection status", area: "Everywhere", help: "Everywhere: say when the connection is lost and when it is back, and what needs the connection (multiplayer) greyed, a press saying why" },
  weaponSkill: { name: "A weapon's least skill", area: "Play", help: "Play: a weapon's line (under the pointer, in a pocket) says the fighting skill a gnome needs to use it (the original keeps that to itself)" },
  workplaceInfo: { name: "Workplaces shown", area: "Play", help: "Play: a workshop's panel shows the gnome assigned to it (tap the face to select it), and a gnome's card says why it is waiting at its workshop" },
} satisfies Record<string, ExtraDef>;
export type Extra = keyof typeof EXTRAS;

const DEFAULTS: Settings = {
  ...(Object.fromEntries(Object.entries(EXTRAS).map(([key, e]) => [key, (e as ExtraDef).on ?? true])) as Record<Extra, boolean>),
  v: 1, classic: false, touchLayout: "auto", layout: "auto", oneHand: "off", language: "auto", speed: 1,
};
let current: Settings = { ...DEFAULTS };
try {
  const stored = JSON.parse(localStorage.getItem("app.settings") ?? "{}");
  // A layout override is for the page it was chosen on, never kept (a phone stuck in another layout).
  delete stored.layout;
  current = { ...DEFAULTS, ...stored, v: DEFAULTS.v };
} catch {
  // defaults
}
/** What's kept (current without this page's own settings). */
let kept: Settings = { ...current };
// "?set=oneHand:right,layout:upright": settings for this page only, not kept (probes, the catalog's frames).
for (const pair of (new URLSearchParams(typeof location === "undefined" ? "" : location.search).get("set") ?? "").split(",").filter(Boolean)) {
  const [key, value] = pair.split(":");
  if (key in DEFAULTS) (current as unknown as Record<string, unknown>)[key] = value === "true" ? true : value === "false" ? false : Number.isNaN(Number(value)) ? value : Number(value);
}

export function settings(): Settings {
  return current;
}

/** Runs `fn` with these settings in force, quietly (no listener hears it) until it is done. */
export async function withSettings<T>(patch: Partial<Settings>, fn: () => Promise<T>): Promise<T> {
  const before = current;
  current = { ...current, ...patch };
  try {
    return await fn();
  } finally {
    current = before;
  }
}

const listeners = new Set<() => void>();

/** Calls `fn` whenever a setting changes; returns what stops it. */
export function onSettings(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Changes a setting; `keep` false: for this page only (a reload forgets it). */
export function setSetting<K extends keyof Settings>(key: K, value: Settings[K], keep = true) {
  current = { ...current, [key]: value };
  if (keep && key !== "layout") {
    kept = { ...kept, [key]: value };
    try {
      localStorage.setItem("app.settings", JSON.stringify(kept));
    } catch {
      // not persisted
    }
  }
  for (const fn of [...listeners]) fn();
}

export const extra = (key: Extra): boolean => !current.classic && current[key];
