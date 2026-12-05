// The contract between the platform and a game. Everything the platform does with a game (run it in
// a worker or a multiplayer room, save and replay it, let the computer play a seat, show its content
// in the Matrix, prove each piece of content with a scene, describe the screen to an agent) goes
// through these types. A new game implements `GameRules` (no DOM) and `GameViewModule` (the screen);
// nothing else in the platform knows what the game is. See docs/plugging-in-a-game.md.

/** A player's illegal command, said back to them (never a bug: the rules turned it down on purpose). */
export class Refusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refusal";
  }
}

/** A player's place in a game, 0-based. */
export type Seat = number;

export type Controller = "human" | "ai" | "none";

export interface PlayerSetup {
  name: string;
  controller: Controller;
}

/** Everything a new game is made from: the same setup and seed make the same game. */
export interface GameSetup {
  seed: number;
  players: PlayerSetup[];
  /** A named start the game knows: "" a normal game, "scene:<id>" a test scene (Scene.id), anything else the game's own. */
  scenario?: string;
  /** The game's own options (map size, difficulty...). */
  options?: Record<string, unknown>;
}

/**
 * A kind of multiplayer room: a shared colony (`coop`: everyone in the room plays the one seat, up to that many people,
 * and one more may come in while it runs) or a game of seats (each person a seat of their own, the computer playing the
 * last ones), begun with `scenario`. `setup`: the room's host gives the game's own window for its choices (MenuView.setup
 * with the room's seats) and the room begins with the scenario it gives instead.
 */
export interface RoomKind {
  id: string;
  /** Its word in English (the page says it in the player's language). */
  label: string;
  coop?: number;
  scenario: string;
  setup?: boolean;
}

/** A room's seats as the game's setup window shows them (MenuView.setup for a room), in their order. */
export interface RoomSetup {
  seats: { name: string; who: "person" | "computer" | "free" }[];
  /** What the room's host chose before (the window opens on it). */
  scenario?: string;
}

/** What every event has; the game adds its own fields. */
export interface GameEvent {
  /** The event's kind ("built", "won"...). */
  e: string;
  /** The seat it concerns (none: everyone). */
  seat?: Seat;
  /**
   * Worth telling a player who is away: a push notification to `seat` (multiplayer rooms only), and a
   * line in their "since you were last here" journal. Rare things only (a goal reached, an attack).
   */
  notify?: { title: string; body: string };
  /** Content entries this event shows in use, as "kind:id" (the Matrix's "AI uses it" column). */
  uses?: string[];
}

/**
 * A line of a journal (GameRules.tell), in English: the page translates `title`, `body` and each of `args` (names of
 * things) and fills %1, %2 from them. A command's line has no title (the page names the player); `at` is the tile it
 * is about.
 */
export interface Told {
  title?: string;
  body: string;
  args?: string[];
  at?: number;
}

/** One line about a game for lists (saves, "your games", the lobby). */
export interface GameSummary {
  title: string;
  /** What stands out now: "Day 3 · 12 colonists · 4 tools". */
  line: string;
  over: boolean;
}

export interface Outcome {
  over: boolean;
  winners: Seat[];
}

// ---- content and its proofs (the Matrix) -----------------------------------------------------------

/** One thing the game has: an item, a building, a skill... */
export interface ContentEntry {
  id: string;
  name: string;
  /** What it does, in the game's words. */
  text?: string;
  /**
   * How far it is implemented, by hand: "done", "part" (works, with the note's caveats), "todo".
   * The Matrix adds what the tools find (its scene proven, the AI using it).
   */
  status: "done" | "part" | "todo";
  note?: string;
}

/** A kind of content ("items", "buildings", "skills"): a section of the Matrix. */
export interface ContentKind {
  id: string;
  name: string;
  entries: ContentEntry[];
}

/**
 * A test scene: the smallest start that shows one content entry working. The Matrix's "Play" opens it
 * in the real game (#play?scene=<id>); sim/scenecheck.ts plays `steps` headless and asks `check`;
 * sim/playablecheck.ts asks whether a person could do the same from the screen (only commands the view
 * offers, each legal when it is given).
 */
export interface Scene<S, C> {
  /** "<kind>:<entry>", e.g. "building:farm". */
  id: string;
  /** What a player should see happen, in one sentence (also the brief for an agent testing it). */
  what: string;
  /** The start: the game's create() with scenario "scene:<id>". */
  setup: GameSetup;
  /** The proof: commands given at these ticks, by these seats. */
  steps: { at: number; seat: Seat; command: C }[];
  /** How long the proof runs (ticks). */
  ticks: number;
  /** null when the entry did its job; else what went wrong. */
  check(state: S): string | null;
}

// ---- the rules ---------------------------------------------------------------------------------------

/**
 * A game's rules: pure, deterministic, no DOM, no clock. The platform calls `tick` at `tickMs` (a
 * turn-based game sets tickMs 0 and is driven only by commands). Same setup and the same commands at
 * the same ticks give the same game, which is what saves, replays and the notes' replays rely on.
 */
export interface GameRules<S, C, E extends GameEvent = GameEvent> {
  /** Kept in saves; a save of another game id is refused. */
  id: string;
  name: string;
  /** Bump when old saves need `upgrade`. */
  version: number;
  /** Milliseconds per simulation step at normal speed (0: no clock, a turn-based game). */
  tickMs: number;
  /** The computer players think every this many ticks. */
  aiEvery: number;
  /**
   * A co-op game: everyone in a multiplayer room plays the same seat (one colony, each with their own view of it and
   * their own orders), up to this many people; a room has that one seat and no computer players, and can be joined
   * while the game runs. Absent: a seat each.
   */
  coop?: number;
  /**
   * The kinds of multiplayer room the lobby's "A new room" offers, in its order (absent: one kind, a co-op one when
   * `coop` is set, else a game of seats with the plain scenario). A game with both a shared colony and games against
   * each other lists both (Diggles: its co-op colony and the original's Deathmatch).
   */
  rooms?: RoomKind[];
  /**
   * Before a new game starts, what the game adds to its setup from the owner's files (a level, say), so the rules
   * stay pure and a save carries it. The same as the view module's `prepare`, without a DOM: the multiplayer host
   * calls it for a room's game (the page calls the view's for a game of one's own).
   */
  prepare?(setup: GameSetup, file: (name: string) => Promise<Uint8Array | null>): Promise<GameSetup>;
  /**
   * How many computer players a new game may have, the first the default (absent: 0 to 3, one by default). One
   * choice: New game asks nothing (a single-player campaign is [0]).
   */
  computerPlayers?: number[];
  /**
   * The ways a new game can begin, in the order New game lists them (the original's: Introduction, Campaign, Skirmish):
   * each a scenario of the game's own ("" the plain one) and its word in English (the page says it in the player's
   * language). `setup`: the game's own start screen asks the player's choices for it first (MenuView.setup: the
   * original's skirmish window, its map and seats), `scenario` is what begins where it can't (the plain menu).
   * Absent: New game asks only what `computerPlayers` offers.
   */
  starts?: { id: string; label: string; scenario: string; setup?: boolean }[];
  /** A new game (scenario "scene:<id>" for a test scene). */
  create(setup: GameSetup): S;
  /** The tick the game is at. */
  tickOf(state: S): number;
  /** Seats, with their names and who plays them now. */
  seats(state: S): PlayerSetup[];
  /**
   * A line for someone who wasn't looking, or null: about an event (for the "since you were last here" journal of a
   * multiplayer room, besides the events that `notify`), or about a command just before it is applied (a shared
   * colony: what another player did, shown to the others as it happens and kept in that journal).
   */
  tell?(state: S, x: { event?: E; command?: C }): Told | null;
  /** Throws a Refusal when `seat` may not give `command` now. */
  validate(state: S, seat: Seat, command: C): void;
  /** Applies a validated command at once (between ticks). */
  apply(state: S, seat: Seat, command: C): E[];
  /** One simulation step. */
  tick(state: S): E[];
  /** The computer's commands for a seat it plays. */
  ai(state: S, seat: Seat): C[];
  outcome(state: S): Outcome;
  /** What one seat may know (hidden information left out); the whole state when nothing is hidden. */
  view(state: S, seat: Seat): S;
  summary(state: S, seat: Seat): GameSummary;
  /** The screen's state in words, for feedback notes and agents (window.app.look()). */
  describe(state: S, seat: Seat): string;
  /** Older saves made current (throws a Refusal when it can't). */
  upgrade?(state: unknown): S;
  /**
   * The save-import slot: a saved game of the original (a file the player picks in Load) made into a
   * state, with a report of what came over and what didn't. Absent: Load offers no import.
   */
  importSave?: { accept: string; read(bytes: Uint8Array, fileName: string): { state: S; report: string[] } };
  /** A command's kind ("dig", "build"...): what playablecheck matches against the view's `offers`. */
  commandKind(command: C): string;
  /**
   * A random command for a seat, legal or not (sim/fuzz.ts throws thousands at the rules: a refusal is
   * fine, any other error is a bug). Absent: the fuzzer only plays AI games with random seeds.
   */
  randomCommand?(state: S, seat: Seat, random: () => number): C;
  /** What must always hold (fuzz and sweeps ask it after every tick): null, or what broke. */
  invariant?(state: S): string | null;
  /** A seat's scorecard (sim/bench.ts, duels): the numbers that say how well it is doing. */
  score?(state: S, seat: Seat): Record<string, number>;
  /** The game's content, for the Matrix. */
  content: ContentKind[];
  /** One scene per content entry (at least), for the Matrix's proofs. */
  scenes: Scene<S, C>[];
}

// ---- the screen --------------------------------------------------------------------------------------

/** A named thing on screen, as fractions of the game's area (feedback pointing, the UI catalog, agents). */
export interface ScreenElement {
  id: string;
  /** "kind: name", e.g. "button: Build farm", "panel: stockpile". */
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How the page is laid out now (the platform decides; the view arranges itself for it). */
export interface Layout {
  /** "desktop", "phone" (held sideways), "upright" (a phone held upright), "tablet". */
  kind: "desktop" | "phone" | "upright" | "tablet";
  /** One-handed play: everything used often within this thumb's reach. */
  hand: "left" | "right" | null;
  /** CSS pixels kept clear for the page's own buttons and the phone's bars. */
  safe: { top: number; right: number; bottom: number; left: number };
  /** CSS pixels the screen's own cut-out (a punch hole, a notch) takes at the top; the view runs under it and keeps
   * what must be read (a text strip) below it. */
  cutTop?: number;
  touch: boolean;
}

/** What the platform gives the game's view. */
export interface ViewContext<C> {
  /** Sends a command for the seat at this screen. */
  send(command: C): void;
  /** The seat this screen plays (spectators: -1). */
  seat: Seat;
  layout(): Layout;
  /** The interface's language, and its translation of a text (`%1`.. filled from args). */
  tr(text: string, ...args: unknown[]): string;
  /**
   * The game's own words for some of the interface's English texts in language `lang` (its things' names as the
   * original's translation from the owner's files says them): `tr` gives these in place of the page's own lines.
   */
  ownWords?(lang: string, words: Record<string, string>): void;
  /** A short message over the game (a refusal, a hint). */
  toast(text: string): void;
  /** Loads one of the owner's original game files (/res/<name>), null when absent: the asset-loader slot. */
  file(name: string): Promise<Uint8Array | null>;
  /** The page's sound switch (☰ → Sound), and whether the game should be quiet now (a voice note is being spoken). */
  muted(): boolean;
  /** Whether one of the interface additions beyond the original is switched on (settings EXTRAS; "classic" turns all off). */
  extra?(key: string): boolean;
  /** Opens the page's own game options (speed, save, start over, main menu), for a game whose own menu lists them. */
  options?(): void;
  /** Leaves the game for the page's main menu (the game's own Main Menu, Quit), or straight into its load list. */
  mainMenu?(open?: "load"): void;
  /** Sets a game running faster than normal back to normal speed (an alarm; a game of one's own only). */
  calm?(): void;
  /**
   * The view can't show the game for a while (a new world being built, its models on their way): `true` holds a
   * single player's clock until `false`, as a note being given does; in a shared room this screen counts as not
   * watching meanwhile (the room holds while nobody is).
   */
  hold?(on: boolean): void;
  /**
   * This game is done with: it is dropped and a new one begins, of a scenario of the game's own ("" the plain one;
   * GameRules.starts): the Introduction going on into the campaign. A game of one's own only.
   */
  newGame?(scenario: string): void;
  /**
   * The other players of a multiplayer room (absent in a game of one's own): `tell` shows them what this player is at
   * (a small record of the game's own, a selection or the view's rectangle say; the newest only, never kept), `on` hears theirs (null: left).
   */
  peers?: {
    tell(data: Record<string, unknown>): void;
    on(cb: (from: string, data: Record<string, unknown> | null) => void): void;
    /** What another player just did to the shared game (GameRules.tell of their command). */
    did?(cb: (from: string, line: Told) => void): void;
  };
  /** A multiplayer room's chat (the platform's, absent in a game of one's own): the game places its line and opens it. */
  chat?: GameChat;
}

/** A line of the game's own news (its newsticker's), shown in the room's conversation among the players' words. */
export interface ChatNews {
  text: string;
  color?: string;
  /** When (ms since 1970). */
  at: number;
  /** Goes to what it is about (the conversation closes). */
  go?: () => void;
}

/** A multiplayer room's chat, drawn by the platform (client coopChat.ts). */
export interface GameChat {
  /** One discreet line: who is typing, the newest words for a while, then how many are unread. The game places it. */
  line: HTMLElement;
  /** Opens the conversation (the room's lines, the game's news and updates among them by time), or closes it. */
  toggle(): void;
  /**
   * The game's news so far, for the conversation (not the other players' doings: the platform has those from the
   * room's record, with their tiles, which `goTile` goes to).
   */
  news(get: () => ChatNews[], goTile?: (tile: number) => void): void;
  isOpen(): boolean;
}

/** A controller button the platform lets a game bind (PS, Create, Options and the touchpad are the console's). */
export type PadButton = "cross" | "circle" | "square" | "triangle" | "l1" | "r1" | "l2" | "r2" | "l3" | "r3" | "up" | "down" | "left" | "right";

/** What a controller button does on a game's screen (the platform's pad/index.ts PadBinding). */
export interface PadKey {
  button: PadButton;
  /** What it does, as the prompts say it (translated). */
  label: string;
  /** With L2 held (the second layer). */
  more?: boolean;
  /** The view's own hotkey it presses (KeyboardEvent.key), with Ctrl when `ctrl`. */
  key?: string;
  ctrl?: boolean;
  act?: () => void;
  /** Again and again while held. */
  repeat?: boolean;
  /** Done only once held this long (ms): a ring fills meanwhile, letting go early cancels (an end of turn: no accidents). */
  hold?: number;
  /** The on-screen element it stands for (a ScreenElement's label or id): its glyph is drawn beside it. */
  near?: string;
  /** Left out of the prompts' bar. */
  quiet?: boolean;
}

/** A game's screen, mounted by the platform into its stage. */
export interface GameView<S, E> {
  /** A new state from the server (with what happened since the last). */
  update(state: S, events: E[]): void;
  /** The layout changed (the view reads ctx.layout()). */
  relayout(): void;
  /** What's on screen as a picture (feedback screenshots, layout previews, the catalog). */
  capture(): HTMLCanvasElement;
  /** The named things on screen now. */
  elements(): ScreenElement[];
  /** Command kinds the screen lets a person give (playablecheck: a scene may use only these). */
  readonly offers: string[];
  /** Keys the view uses itself (Feedback's F steps aside for them). */
  readonly keys?: string[];
  /** A short line about the view's own state for notes ("build menu open: farm"). */
  context?(): Record<string, unknown>;
  /**
   * What the view itself saw go wrong lately (a walker sliding without a walking animation, one standing inside a
   * thing, an animation it has no clip for...), newest last: sent along with the player's telemetry, so an agent
   * finds the moment without a note.
   */
  oddities?(): { tick: number; kind: string; what: string; x: number; y: number }[];
  /** A note is being given over the game (the platform stops all input meanwhile): hold the picture still (no animation). */
  freeze?(on: boolean): void;
  /**
   * Played with a game console's controller (docs/controller.md): the buttons on each of the view's screens (Cross
   * clicks, Square held is the right click, Circle is Back: the platform's), the right stick over the view.
   */
  readonly pad?: {
    context?(): string;
    bindings(context: string): PadKey[];
    look?(context: string, x: number, y: number, dt: number): boolean;
    lookLabel?(context: string): string | null;
  };
  destroy(): void;
}

/** One line of the main menu, as the platform offers it (the game's own start screen draws them: GameViewModule.menu). */
export interface MenuEntry {
  /** "continue", "new", "load", "rooms"...: the entry's name for probes and the UI catalog (data-el "menu<Id>"). */
  id: string;
  /** Its word, in the player's language. */
  label: string;
  /** A second, smaller line (Continue: which game it is, who played last and when). */
  line?: string;
  /** The one a player most likely wants (Continue): first and biggest. */
  main?: boolean;
  /** Set apart at the end (as an original's Quit). */
  apart?: boolean;
  /** Only to be read (a list's "nothing here yet"): drawn dim, not pressed. */
  off?: boolean;
  go(): void;
  /** The entry can be taken away (a game in Load game's list): the menu offers it beside the word and asks twice. */
  drop?(): void;
}

/** What the platform gives a game's own start screen. */
export interface MenuContext {
  layout(): Layout;
  tr(text: string, ...args: unknown[]): string;
  /** One of the owner's original game files (/res/<name>), null when absent. */
  file(name: string): Promise<Uint8Array | null>;
  muted(): boolean;
  /** A line about the build ("abc1234 · 13 Nov"), for where the original shows its version. */
  version?: string;
  /**
   * The address a <video> streams one of the owner's films from (/video/<name>: byte ranges, kept on the device by the
   * service worker after its first play). The file may be missing: the element then fails, and a HEAD answers 404.
   */
  video?(name: string): string;
}

/** A game's own start screen, mounted by the platform into its stage. */
export interface MenuView {
  /** The entries to show now (called again when one comes or changes: a game with friends found, a new language). */
  set(entries: MenuEntry[]): void;
  relayout(): void;
  /**
   * A way to begin that asks the player's choices first (GameRules.starts' `setup`): the game's own window for them,
   * drawn on its start screen (the original's skirmish window: the map, the seats...). `done` gets the scenario to begin,
   * or null to go back to New game's list. For a room (`id` a RoomKind's, `room` its seats) the same window asks the
   * room's choices; `about` is a line saying them in the player's language, for the room's page.
   */
  setup?(id: string, done: (scenario: string | null, about?: string) => void, room?: RoomSetup): void;
  /** A note is being given over it: hold the picture still. */
  freeze?(on: boolean): void;
  /** What it shows as a picture, the stage's size (feedback screenshots). Its root element carries data-el "mainMenu". */
  capture?(): HTMLCanvasElement;
  destroy(): void;
}

export interface GameViewModule<S, C, E> {
  /**
   * The game's own start screen behind and around the platform's menu entries (the original's main menu: its picture or
   * scene, its fonts and buttons). Resolves null when the game can't draw it (the owner's files aren't there): the
   * platform then draws its plain menu, as it does for a game without this slot.
   */
  menu?(host: HTMLElement, ctx: MenuContext): Promise<MenuView | null>;
  /**
   * The languages the owner's files speak (two-letter codes), the one their copy of the game was bought in first, then
   * any others added beside it. The platform's "automatic" language is the browser's when the files have it, else the
   * first of these, so a player with only a Polish copy gets the whole page in Polish, not English words around
   * Polish names. Absent or empty: the browser's language alone decides.
   */
  languages?(file: (name: string) => Promise<Uint8Array | null>): Promise<string[]>;
  /** Command kinds the screen lets a person give (the same as GameView.offers; read headless by playablecheck). */
  offers: string[];
  /**
   * Before a new game starts, the game may add to its setup what it reads from the owner's files (a level, say), so
   * the rules stay pure and a save carries it. Absent: the setup goes as it is.
   */
  prepare?(setup: GameSetup, file: (name: string) => Promise<Uint8Array | null>): Promise<GameSetup>;
  /**
   * Before a saved game goes on, the game may bring up to date what its state took from the owner's files when it
   * began (data read from them since, an old save lacks). Absent: the state goes on as it is.
   */
  renew?(state: S, file: (name: string) => Promise<Uint8Array | null>): Promise<S>;
  mount(host: HTMLElement, ctx: ViewContext<C>): Promise<GameView<S, E>>;
}

// ---- small shared helpers ---------------------------------------------------------------------------

/** A seeded random generator (mulberry32): the state is one number, kept in the game state. */
export function nextRandom(seed: number): [value: number, seed: number] {
  let t = (seed + 0x6d2b79f5) | 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}
