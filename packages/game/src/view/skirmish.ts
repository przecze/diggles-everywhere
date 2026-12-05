// The original's skirmish window (New game → Skirmish mode), the start screen's page 5 (GUI::ViWinStartMenu), read in
// The engine (docs/engine-re.md "The skirmish window"): the engine sets it up, the engine lays it out,
// The engine answers its presses, the engine fills its map list, the engine draws the map's picture and the two
// frames. On a page of 800 x 600 (the window's own size, centred on the screen; the menu's logo stays above it):
//
// - Modus and its value (normal, a press Sandkasten and back: the engine's modes 3 and 4, the choice in the list
//   forgotten), Zwerge and its value (5 at first, a press one more, past 10 back to 5): the words in the font `huge`,
//   the values in `bigbig`.
// - The seats, framed: the headers Spieler, Clan and Team in `big`; four rows, each the seat's number on its colour,
//   the player's word or the computer's style (agressiv, normal, defensiv: a press the next), its clan (Wiggle,
//   Voodoo, Knocker, Brain, Vampyr: a press the next) and its team ("-": the window's handler has no answer to a press
//   on it, nor on the number). The original's defaults: every computer seat normal, every clan Wiggle, no teams.
// - The maps, framed with the picture: a list (ViWinListCtrl, rows of 24 in `standard`) of the GameScripts maps with
//   `_dm_` in their name, each by its own title (its script's first line, `_` as spaces), none chosen at first; the
//   chosen map's picture (data/gui/docpix/<map>.tga, 200 x 168) beside it.
// - Start ("Go !") and Abbrechen ("Cancel") in `huge`: Start dark (60, 60, 60) and deaf until a map is chosen; it
//   begins the map with the seats (scenario `skirmish:...`, world/multi.ts; GameScripts/multiplayer.tcl).
// - Sandkasten (the Sandbox, world/sandbox.ts): the list holds the four worlds instead (the engine(0x40) through
//   The engine: the GameScripts files `sandbox_<world>.tcl`, each by the name after its `_`: Kristall, Lava, Schwefel,
//   Urwald; the original's saved sandboxes after them are our running games under Load game), no picture; the other
//   seats are drawn off (the engine in mode 4: their numbers, plays and clans disabled, and every team), the player's
//   clan pressable still. Start begins the chosen world's sandbox with the Zwerge and the player's clan.
//
// A room's choices (the lobby's Game settings for a Deathmatch room, MenuView.setup with the room's seats) are the
// original's Host game page (the engine, docs/engine-re.md "The host's page"), drawn in this window's pieces: its
// seats as the room has them (up to eight rows at its 25 px step), each the person's name, "CPU" (PlayerType 2) or
// "none" (0: the engine's own words, not translated), the clan a press the next, the team a press the next ("-", 0..3:
// that page's team cells answer a press, the skirmish window's don't); Modus "Counter Wiggles", "Capture The Flag" or
// "Death Match" (the engine's own words; a press the next, the room's kind the first); Zwerge; Karte the list of the
// `_dm_` maps with starts for every seat, in Counter Wiggles the `_cw_` maps (their two sides' starts serve every
// seat), a map of the other list forgotten at the press. In Counter Wiggles a person's team cell says the side its
// team makes it ("Counters" or "Terrors", the page's own words: (team + 1) % 2, world/multi.ts cwSide), a press the
// next team as ever; the computer's and nobody's "-", drawn off (no gnomes of theirs in it). Go! gives the room the
// scenario (`cw:...`, `cf:...`, `dm:...`) and a line saying it, the mode first.
//
// The words are bare text buttons as the menu's (grey, yellow under the pointer, white while pressed); a label keeps
// the grey and takes no press. A phone gets the same pieces arranged for one thumb, never another design: the maps
// and the picture away from the thumb, the modes, the seats and Go! on its side (upright: the maps on top, Go! at the
// bottom). Its frames and the list's rows are the same; only sizes and places change.
import type { Layout, RoomSetup } from "@app/kit";
import { adoptCss } from "./css.ts";
import { type Kft, lineWidth } from "./kft.ts";
import { GNOME_COUNTS, MP_MAPS, MP_SEATS, type Mode, RACES, ROOM_MODES, STYLES, type SkirmishSeat, SKIRMISH_SEATS, cwSide, loadMpMap, modeMaps, parseSkirmish, skirmishScenario } from "../world/multi.ts";
import { SANDBOX_WORLDS, type SandboxWorld, sandboxScenario } from "../world/sandbox.ts";

type Files = (name: string) => Promise<Uint8Array | null>;
/** A word in one of the original's fonts at a scale (menu.ts `word`: its element, kept for the screenshot). */
export type Word = (font: Kft | null, text: string, scale: number, cls?: string) => HTMLElement;
type Box = { x: number; y: number; w: number; h: number };

/** The page (the engine: 800 x 600, centred on the screen). */
const PAGE = { w: 800, h: 600 };
/**
 * The pieces at the original's places on the page (the engine, its origin 10 250 added; The engine's frames and
 * picture for an 800 x 600 window): [x, y, w, h].
 */
const AT = {
  modeLabel: [145, 190, 130, 40],
  modeValue: [265, 195, 155, 40],
  gnomesLabel: [445, 190, 130, 40],
  gnomesValue: [555, 195, 130, 40],
  seatFrame: [43, 254, 292, 181],
  mapFrame: [343, 254, 413, 181],
  headPlayer: [30, 260, 150, 25],
  headClan: [160, 260, 80, 25],
  headTeam: [250, 260, 70, 25],
  /** A seat's row: its top, the step between rows, its height (more than four rows: the host page's step, 25). */
  rows: [310, 27, 20],
  roomStep: 25,
  chip: [42, 30, 15],
  style: [30, 150],
  clan: [160, 80],
  team: [250, 85],
  list: [350, 260, 200, 168],
  picture: [553, 259, 200, 168],
  go: [150, 480, 250, 40],
  cancel: [360, 480, 250, 40],
} as const;
/** A list row's height (the engine). */
const ITEM_H = 24;

/**
 * The seats' colours (the engine's table the window's numbers are drawn on; the multiplayer flags
 * fahne_mp_<colour>.tga are the same eight): red, blue, green, orange, cyan, pink, brown, black.
 */
export const SEAT_COLOURS = ["rgb(254,2,1)", "rgb(0,0,254)", "rgb(0,254,2)", "rgb(251,128,0)", "rgb(0,254,252)", "rgb(255,1,255)", "rgb(135,85,0)", "rgb(10,10,10)"];

/** The window's words (messages.txt keys: Spieler, agressiv, normal, defensiv, Modus, Zwerge, Start, Abbrechen; the
 * installers' own lines are in the page's tables). */
const STYLE_WORD: Record<SkirmishSeat["style"], string> = { player: "Player", aggressive: "aggressive", normal: "normal", defensive: "defensive", none: "-" };
/** The host page's words for a seat no person plays (the engine: PlayerType 2 "CPU", 0 "none"; literal, never
 * translated, as its Modus words are: multi.ts ROOM_MODES). */
const CPU = "CPU";
const NOBODY = "none";
/** The host page's team cell in Counter Wiggles: the side a person's team makes (the engine; literal, as its other
 * words). */
const CW_SIDE_WORD = ["Counters", "Terrors"];

const CSS = `
.dgm .skw{position:absolute;inset:0;pointer-events:none}
.dgm .skw>*{position:absolute;box-sizing:border-box;pointer-events:auto}
.dgm .skw .e{padding:0;min-width:0;overflow:visible}
.dgm .skw .lab{display:flex;align-items:center;justify-content:center;color:rgb(200,200,200);pointer-events:none;overflow:visible}
.dgm .skw .fr{border:1px solid rgb(100,100,100);pointer-events:none}
.dgm .skw .chip{pointer-events:none;display:flex;align-items:center;justify-content:center;color:rgb(200,200,200);overflow:visible}
.dgm .skw .mlist{overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgb(100,100,100) transparent;touch-action:pan-y}
.dgm .skw .it{appearance:none;-webkit-appearance:none;display:flex;align-items:center;width:100%;border:0;margin:0;padding:0 0 0 6px;background:rgba(0,0,0,.59);color:rgb(200,200,200);cursor:pointer;-webkit-tap-highlight-color:transparent;overflow:hidden;box-sizing:border-box}
@media (hover:hover){.dgm .skw .it:hover{background:rgba(70,70,70,.75)}}
.dgm .skw .it.on{background:rgb(200,200,200);color:rgb(16,16,16)}
.dgm .skw .it .t{filter:none}
.dgm .skw .pic{pointer-events:none;object-fit:fill;image-rendering:auto}
.dgm .skw .e.off,.dgm .skw .lab.off,.dgm .skw .chip.off{color:rgb(60,60,60)}
`;

export class SkirmishWindow {
  readonly el = document.createElement("div");
  private files: Files;
  private tr: (text: string, ...args: unknown[]) => string;
  private word: Word;
  private done: (scenario: string | null, about?: string) => void;
  /** A room's choices (the host page): its seats as the room has them; null for New game's skirmish. */
  private room: RoomSetup | null;
  private fonts: { big: Kft | null; bigbig: Kft | null; huge: Kft | null; std: Kft | null };
  /** Every map a list may offer, by file and title (the script's first line), and the seats with starts there (the list
   * shows a mode's: shown). */
  private maps: { name: string; title: string; seats: number[] }[] = [];
  private pictures = new Map<string, { url: string; bitmap: ImageBitmap } | null>();
  /** The chosen map, or in the Sandbox the world's script (`sandbox_<world>`); none at first: Start waits for one. */
  private map: string | null = null;
  /** Modus: Sandkasten (the engine's mode 4) rather than normal (3). */
  private sandbox = false;
  /** A room's Modus (the host page's: Capture The Flag, Death Match). */
  private mode: Mode = "DM";
  private gnomes = GNOME_COUNTS[0];
  /** The engine's seats: the player's, then the computer's, normal; every clan Wiggle; no teams. A room's: who plays
   * each as the room has it (a person, the computer at std_ai's normal, nobody). */
  private seats: SkirmishSeat[];
  private listTop = 0;
  /** Where the last layout put the pieces (for the screenshot's frames, chips and picture). */
  private drawn: { frames: Box[]; chips: { box: Box; colour: string }[]; picture: Box | null } = { frames: [], chips: [], picture: null };
  private last: { L: Layout; W: number; H: number } | null = null;
  private keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") e.preventDefault(), this.done(null);
    else if (e.key === "Enter" && this.map) e.preventDefault(), this.go();
  };

  constructor(o: { files: Files; tr: (text: string, ...args: unknown[]) => string; word: Word; huge: Kft | null; done: (scenario: string | null, about?: string) => void; room?: RoomSetup; mode?: Mode }) {
    this.files = o.files;
    this.tr = o.tr;
    this.word = o.word;
    this.done = o.done;
    this.fonts = { big: null, bigbig: null, huge: o.huge, std: null };
    this.room = o.room ? { ...o.room, seats: (o.room.seats.length ? o.room.seats : [{ name: "", who: "person" as const }, { name: "", who: "free" as const }]).slice(0, MP_SEATS) } : null;
    this.seats = this.room
      ? this.room.seats.map((st) => ({ style: st.who === "person" ? "player" : st.who === "computer" ? "normal" : "none", race: 0, team: -1 }))
      : Array.from({ length: SKIRMISH_SEATS }, (_, k) => ({ style: k ? "normal" : "player", race: 0, team: -1 }));
    // A room's Modus at first its kind's; its earlier choice opens again as it was: its Modus, map, Zwerge, each seat's
    // clan and team.
    if (o.mode && ROOM_MODES.some((m) => m.mode === o.mode)) this.mode = o.mode;
    const was = this.room?.scenario ? parseSkirmish(this.room.scenario) : null;
    if (was && ROOM_MODES.some((m) => m.mode === was.mode)) {
      this.mode = was.mode;
      this.map = was.map;
      this.gnomes = GNOME_COUNTS.includes(was.gnomes) ? was.gnomes : this.gnomes;
      for (const [k, st] of this.seats.entries()) if (was.seats[k]) (st.race = was.seats[k].race), (st.team = was.seats[k].team);
    } else this.shareSides();
    this.el.className = "skw";
    this.el.dataset.el = this.room ? "hostWindow" : "skirmishWindow";
    this.el.dataset.label = this.room ? "panel: Host game" : "panel: Skirmish mode";
    adoptCss(CSS, "skirmish");
    addEventListener("keydown", this.keys);
  }

  /** The fonts and the maps' titles from the owner's files. */
  async load(font: (path: string) => Promise<Kft | null>) {
    const [big, bigbig, std] = await Promise.all(["gui/fonts/percolator_expert_21.kft", "gui/fonts/percolator_expert_24.kft", "gui/fonts/verdana_11.kft"].map(font));
    Object.assign(this.fonts, { big, bigbig, std });
    const maps = await Promise.all(MP_MAPS.map((n) => loadMpMap(this.files, n).catch(() => null)));
    // (A title "leer" is a slot left empty: the engine drops it.)
    this.maps = maps.filter((m) => !!m && m.title !== "leer").map((m) => ({ name: m!.name, title: m!.title.replace(/_/g, " "), seats: m!.seats }));
    if (this.map && !this.shown().some((m) => m.name === this.map)) this.map = null;
    if (this.map) void this.choose(this.map);
  }

  /**
   * The maps the list shows (the engine): the mode's, `_cw_` in Counter Wiggles and `_dm_` in the others; a room's
   * Deathmatch and Capture the Flag only those with a start for each of its seats, so nobody's seat is left without
   * gnomes (Counter Wiggles' two sides' starts serve every seat).
   */
  private shown() {
    const mode = this.room ? this.mode : "SM";
    const names = new Set(modeMaps(mode));
    return this.maps.filter((m) => names.has(m.name) && (!this.room || mode === "CW" || this.seats.every((_, k) => m.seats.includes(k))));
  }

  /** Lays the window out on the screen (the menu's relayout): the original's page on a desktop or tablet, one thumb's
   * arrangement of the same pieces on a phone. */
  layout(L: Layout, W: number, H: number) {
    this.last = { L, W, H };
    const keep = this.el.querySelector<HTMLElement>(".mlist")?.scrollTop;
    if (keep !== undefined) this.listTop = keep;
    for (const c of [...this.el.children]) if (c.tagName !== "STYLE") c.remove();
    const p = L.kind === "phone" ? this.sideways(L, W, H) : L.kind === "upright" ? this.upright(L, W, H) : this.page(W, H);
    this.build(p);
  }

  /** The original's page, centred and scaled as the menu's screen is (its fonts' own pixels at the original's size). */
  private page(W: number, H: number): Plan {
    const k = Math.max(0.6, Math.min(1.5, W / 1024, H / 768));
    const x0 = (W - PAGE.w * k) / 2;
    const y0 = (H - PAGE.h * k) / 2;
    const b = (a: readonly number[]): Box => ({ x: x0 + a[0] * k, y: y0 + a[1] * k, w: a[2] * k, h: a[3] * k });
    const n = this.seats.length;
    const [rowTop, step0, rowH] = AT.rows;
    const step = n > SKIRMISH_SEATS ? AT.roomStep : step0;
    // More rows than four (a room's): the frames longer by as much, Start and Cancel under them.
    const grow = Math.max(0, rowTop + (n - 1) * step + rowH + 24 - (AT.seatFrame[1] + AT.seatFrame[3]));
    const longer = (a: readonly number[], by = grow) => [a[0], a[1], a[2], a[3] + by];
    const lower = (a: readonly number[]) => [a[0], a[1] + grow, a[2], a[3]];
    const rows = Array.from({ length: n }, (_, i) => {
      const y = rowTop + i * step;
      return { chip: b([AT.chip[0], y, AT.chip[1], AT.chip[2]]), style: b([AT.style[0], y, AT.style[1], rowH]), clan: b([AT.clan[0], y, AT.clan[1], rowH]), team: b([AT.team[0], y, AT.team[1], rowH]) };
    });
    return {
      scale: { label: k, value: k, head: k, cell: k, item: k, go: k, chip: k },
      fonts: { label: "huge", value: "bigbig", go: "huge" },
      modeLabel: b(AT.modeLabel),
      modeValue: b(AT.modeValue),
      gnomesLabel: b(AT.gnomesLabel),
      gnomesValue: b(AT.gnomesValue),
      frames: [b(longer(AT.seatFrame)), b(longer(AT.mapFrame))],
      head: [b(AT.headPlayer), b(AT.headClan), b(AT.headTeam)],
      rows,
      list: b(longer(AT.list)),
      itemH: ITEM_H * k,
      picture: b(AT.picture),
      go: b(lower(AT.go)),
      cancel: b(lower(AT.cancel)),
    };
  }

  /**
   * A phone held sideways: two columns, the thumb's (the modes, the seats, Go! at its foot, Cancel beside it) and the
   * maps' (the list, the picture beside it), each framed as the page's pieces; clear of the phone's own bar. A short
   * screen (a browser's bars over a small phone) moves Modus and Zwerge over the maps, so the seats keep rows a thumb
   * can hit.
   */
  private sideways(L: Layout, W: number, H: number): Plan {
    const pad = 10;
    const gap = 6;
    const top = L.safe.top + pad;
    const bottom = H - L.safe.bottom - pad;
    const left = L.safe.left + pad;
    const right = W - L.safe.right - pad;
    const avail = bottom - top;
    const goH = Math.max(36, Math.min(48, avail * 0.14));
    const modeH = Math.max(32, Math.min(44, avail * 0.12));
    const headH = Math.max(20, Math.min(26, avail * 0.07));
    // The seats' rows in a column's height (seatTable's frame: its header, the rows, its edges).
    const rowsIn = (h: number) => Math.min(42, (h - headH - 10) / this.seats.length);
    const modeOver = rowsIn(avail - goH - gap - modeH - 2) >= 30;
    const rowH = Math.max(26, rowsIn(avail - goH - gap - (modeOver ? modeH + 2 : 0)));
    const colW = Math.min(380, Math.max(300, (right - left) * 0.5));
    const thumbRight = L.hand !== "left";
    const cx = thumbRight ? right - colW : left;
    const mx0 = thumbRight ? left : left + colW + 12;
    const mx1 = thumbRight ? right - colW - 12 : right;
    const mapW = mx1 - mx0;
    const s = Math.max(0.78, Math.min(1, rowH / 40));
    const mode = modeOver ? this.modeRow(cx, top, colW, modeH, s) : this.modeRow(mx0, top, mapW, modeH, s);
    const seats = this.seatTable(cx, top + (modeOver ? modeH + 6 : 4), colW, headH, rowH, s);
    const goY = bottom - goH;
    const half = colW / 2;
    // Go! on the thumb's side, Cancel beside it.
    const go = { x: thumbRight ? cx + half : cx, y: goY, w: half, h: goH };
    const cancel = { x: thumbRight ? cx : cx + half, y: goY, w: half, h: goH };
    // The maps: the list (as many rows as fit) and the picture at its original size where there is room.
    const mapsTop = modeOver ? top : top + modeH + gap;
    const mapsH = bottom - mapsTop;
    const picW = Math.min(200, Math.max(120, mapW - 170 - 8));
    const listW = mapW - picW - 8;
    const listX = thumbRight ? mx0 : mx0 + picW + 8;
    const picX = thumbRight ? mx0 + listW + 8 : mx0;
    const list = { x: listX + 1, y: mapsTop + 1, w: listW - 2, h: mapsH - 2 };
    const picH = Math.min(mapsH, picW * (168 / 200));
    const picture = { x: picX, y: mapsTop, w: picH * (200 / 168), h: picH };
    return {
      scale: phoneScale(s),
      fonts: { label: "huge", value: "bigbig", go: "huge" },
      ...mode,
      frames: [seats.frame, { x: mx0, y: mapsTop, w: mapW, h: mapsH }],
      head: seats.head,
      rows: seats.rows,
      list,
      itemH: Math.max(34, Math.min(40, rowH)),
      picture,
      go,
      cancel,
    };
  }

  /** A phone held upright: the maps on top (the list, the picture beside it), the modes and the seats under them, Go!
   * and Cancel at the foot where the thumb is. */
  private upright(L: Layout, W: number, H: number): Plan {
    const pad = 12;
    const top = L.safe.top + pad;
    const bottom = H - L.safe.bottom - pad;
    const left = L.safe.left + pad;
    const width = W - L.safe.left - L.safe.right - pad * 2;
    const goH = 52;
    const modeH = 44;
    const headH = 26;
    // (A room's more rows share the height the maps leave: never under what a thumb hits.)
    const rowH = Math.max(34, Math.min(44, (bottom - top - goH - 12 - 8 - modeH - 12 - 150 - headH - 6) / this.seats.length));
    const s = Math.max(0.8, Math.min(1, width / 360));
    const goY = bottom - goH;
    const seatsH = headH + rowH * this.seats.length + 6;
    const seatY = goY - 12 - seatsH;
    const modeY = seatY - 8 - modeH;
    const mapsH = Math.max(150, modeY - 12 - top);
    const seats = this.seatTable(left, seatY, width, headH, rowH, s);
    const mode = this.modeRow(left, modeY, width, modeH, s);
    const picW = Math.min(200, width * 0.46);
    const listW = width - picW - 8;
    const thumbRight = L.hand !== "left";
    const listX = thumbRight ? left : left + picW + 8;
    const picX = thumbRight ? left + listW + 8 : left;
    const half = width / 2;
    return {
      scale: phoneScale(s),
      fonts: { label: "huge", value: "bigbig", go: "huge" },
      ...mode,
      frames: [seats.frame, { x: left, y: top, w: width, h: mapsH }],
      head: seats.head,
      rows: seats.rows,
      list: { x: listX + 1, y: top + 1, w: listW - 2, h: mapsH - 2 },
      itemH: 40,
      picture: { x: picX, y: top, w: picW, h: picW * (168 / 200) },
      go: { x: thumbRight ? left + half : left, y: goY, w: half, h: goH },
      cancel: { x: thumbRight ? left : left + half, y: goY, w: half, h: goH },
    };
  }

  /**
   * Modus and Zwerge with their values in one row (a phone's), the row shared out by how wide each word is at its size:
   * a long Modus ("Capture The Flag") drawn as large as the row allows, never squeezed into a quarter of it beside a
   * "5" with room to spare. (The widest of its values: a press on it leaves the row as it is; a value a thumb presses
   * at least TOUCH wide.)
   */
  private modeRow(x: number, y: number, w: number, h: number, s: number) {
    const k = phoneScale(s);
    const width = (font: Kft | null, texts: string[], scale: number) => Math.max(...texts.map((t) => ((font && lineWidth(font, t)) ?? t.length * 14) * scale)) + 12;
    const values = this.room ? ROOM_MODES.map((m) => m.word) : [this.tr("normal"), this.tr("Sandbox")];
    const want = [width(this.fonts.huge, [this.tr("Mode")], k.label), Math.max(TOUCH, width(this.fonts.bigbig, values, k.value)), width(this.fonts.huge, [this.tr("Dwarves")], k.label), Math.max(TOUCH, width(this.fonts.bigbig, GNOME_COUNTS.map(String), k.value))];
    const share = w / want.reduce((a, b) => a + b, 0);
    let at = x;
    const [modeLabel, modeValue, gnomesLabel, gnomesValue] = want.map((v) => ({ x: (at += v * share) - v * share, y, w: v * share, h }));
    return { modeLabel, modeValue, gnomesLabel, gnomesValue };
  }

  /** The seats' table in a box (a phone's): the headers, a row a seat; the number's chip, the style, the clan, the team. */
  private seatTable(x: number, y: number, w: number, headH: number, rowH: number, s: number) {
    const chipW = 30 * s;
    // (The team's cell as wide as its widest word at the cells' size: Counter Wiggles' "Counters", never shrunk below
    // what a phone can read.)
    const words = this.room && this.mode === "CW" ? CW_SIDE_WORD : ["-"];
    const teamW = Math.max(44, w * 0.14, ...words.map((t) => ((this.fonts.big && lineWidth(this.fonts.big, t)) ?? t.length * 12) * phoneScale(s).cell + 10));
    const styleW = (w - chipW - teamW - 12) * 0.55;
    const clanW = w - chipW - teamW - 12 - styleW;
    const sx = x + 6 + chipW;
    const cx = sx + styleW;
    const tx = cx + clanW;
    const head: [Box, Box, Box] = [{ x: sx, y, w: styleW, h: headH }, { x: cx, y, w: clanW, h: headH }, { x: tx, y, w: teamW, h: headH }];
    const rows = Array.from({ length: this.seats.length }, (_, i) => {
      const ry = y + headH + 4 + i * rowH;
      return { chip: { x: x + 6, y: ry + (rowH - 15 * s) / 2, w: chipW, h: 15 * s }, style: { x: sx, y: ry, w: styleW, h: rowH }, clan: { x: cx, y: ry, w: clanW, h: rowH }, team: { x: tx, y: ry, w: teamW, h: rowH } };
    });
    return { head, rows, frame: { x, y: y - 4, w, h: headH + 8 + rowH * this.seats.length + 2 } };
  }

  /** The pieces made at their places. */
  private build(p: Plan) {
    const { tr, word } = this;
    const f = this.fonts;
    const font = (n: "big" | "bigbig" | "huge") => f[n] ?? f.big ?? f.huge;
    const place = (el: HTMLElement, b: Box) => Object.assign(el.style, { left: `${Math.round(b.x)}px`, top: `${Math.round(b.y)}px`, width: `${Math.round(b.w)}px`, height: `${Math.round(b.h)}px` });
    /** A piece at its place, by its name (and the catalog's label, for what isn't a button). */
    const add = <T extends HTMLElement>(el: T, b: Box, name: string, label?: string): T => {
      place(el, b);
      el.dataset.el = name;
      if (label) el.dataset.label = label;
      this.el.append(el);
      return el;
    };
    /** A word as a label: the normal grey, no press (the window's text buttons made disabled, state 5). */
    const label = (text: string, fnt: Kft | null, s: number, b: Box, name: string) => {
      const el = add(document.createElement("div"), b, name, `label: ${text}`);
      el.className = "lab";
      el.setAttribute("aria-label", text);
      el.append(word(fnt, text, fitScale(fnt, text, s, b.w)));
      return el;
    };
    /** A word as a button: a press does `go`; `off`: dark and deaf (Start before a map is chosen). */
    const button = (text: string, fnt: Kft | null, s: number, b: Box, name: string, go: () => void, off = false) => {
      const el = add(document.createElement("button"), b, name);
      el.className = `e${off ? " off" : ""}`;
      el.title = text;
      el.append(word(fnt, text, fitScale(fnt, text, s, b.w)));
      if (off) el.tabIndex = -1;
      else el.onclick = go;
      return el;
    };
    const frames: Box[] = [];
    for (const [i, b] of p.frames.entries()) {
      const el = add(document.createElement("div"), b, i ? "skirmishMapFrame" : "skirmishSeatFrame", i ? "frame: the maps" : "frame: the seats");
      el.className = "fr";
      frames.push(b);
    }

    // Modus (normal or Sandkasten: a press the other, the list's choice forgotten) and Zwerge.
    label(tr("Mode"), font(p.fonts.label), p.scale.label, p.modeLabel, "skirmishModeLabel");
    // (A room's: the host page's modes, a press the next; the chosen map stays where the next mode lists it, the same
    // `_dm_` list for Capture The Flag and Death Match.)
    if (this.room)
      button(this.modeWord(), font(p.fonts.value), p.scale.value, p.modeValue, "skirmishMode", () => {
        const i = ROOM_MODES.findIndex((m) => m.mode === this.mode);
        this.mode = ROOM_MODES[(i + 1) % ROOM_MODES.length].mode;
        this.shareSides();
        if (this.map && !this.shown().some((m) => m.name === this.map)) (this.map = null), (this.listTop = 0);
        this.again();
      });
    else
      button(this.sandbox ? tr("Sandbox") : tr("normal"), font(p.fonts.value), p.scale.value, p.modeValue, "skirmishMode", () => {
        this.sandbox = !this.sandbox;
        this.map = null;
        this.listTop = 0;
        this.again();
      });
    label(tr("Dwarves"), font(p.fonts.label), p.scale.label, p.gnomesLabel, "skirmishGnomesLabel");
    button(String(this.gnomes), font(p.fonts.value), p.scale.value, p.gnomesValue, "skirmishGnomes", () => {
      const i = GNOME_COUNTS.indexOf(this.gnomes);
      this.gnomes = GNOME_COUNTS[(i + 1) % GNOME_COUNTS.length];
      this.again();
    });

    // The seats.
    const big = font("big");
    label(tr("Player"), big, p.scale.head, p.head[0], "skirmishHeadPlayer");
    label(tr("Clan"), big, p.scale.head, p.head[1], "skirmishHeadClan");
    label(tr("Team"), big, p.scale.head, p.head[2], "skirmishHeadTeam");
    const chips: { box: Box; colour: string }[] = [];
    for (const [k, r] of p.rows.entries()) {
      const seat = this.seats[k];
      // (In the Sandbox nobody plays but the player: the other seats are drawn off.)
      const off = this.sandbox && k > 0;
      const chip = add(document.createElement("div"), r.chip, `skirmishSeat${k + 1}`, `chip: seat ${k + 1}`);
      chip.className = `chip${off ? " off" : ""}`;
      chip.style.background = SEAT_COLOURS[k];
      chip.append(word(big, String(k + 1), p.scale.chip * 0.8));
      chips.push({ box: r.chip, colour: SEAT_COLOURS[k] });
      // The style's word, kept clear of the number's chip and of the clan's (the original's boxes overlap: its German
      // words are short, "defensive" is not).
      const sb = clearOf(r.style, r.chip, r.clan);
      // A room's seat: who plays it (the person's name, the computer, nobody), as the room has it.
      const who = this.room?.seats[k];
      if (who) label(who.who === "person" ? who.name || tr("Player") : who.who === "computer" ? CPU : NOBODY, big, p.scale.cell, sb, `skirmishStyle${k + 1}`);
      else if (seat.style === "player") label(tr("Player"), big, p.scale.cell, sb, `skirmishStyle${k + 1}`);
      else
        button(
          tr(STYLE_WORD[seat.style]),
          big,
          p.scale.cell,
          sb,
          `skirmishStyle${k + 1}`,
          () => {
            const i = STYLES.indexOf(seat.style as (typeof STYLES)[number]);
            seat.style = STYLES[(i + 1) % STYLES.length];
            this.again();
          },
          off,
        );
      button(
        RACES[seat.race] ?? RACES[0],
        big,
        p.scale.cell,
        r.clan,
        `skirmishClan${k + 1}`,
        () => {
          seat.race = (seat.race + 1) % RACES.length;
          this.again();
        },
        off,
      );
      // (Counter Wiggles: a person's side by the team; the computer's and nobody's none, off.)
      const cw = this.room && this.mode === "CW";
      const side = cw ? cwSide(seat) : -1;
      const team = cw ? (CW_SIDE_WORD[side] ?? "-") : seat.team >= 0 ? String(seat.team) : "-";
      if (this.room && (!cw || side >= 0))
        button(team, big, p.scale.cell, r.team, `skirmishTeam${k + 1}`, () => {
          seat.team = seat.team >= 3 ? -1 : seat.team + 1;
          this.again();
        });
      else label(team, big, p.scale.cell, r.team, `skirmishTeam${k + 1}`).classList.toggle("off", this.sandbox || !!cw);
    }

    // The maps (or the Sandbox's worlds): the list, the chosen map's picture.
    const list = add(document.createElement("div"), p.list, "skirmishMaps", this.sandbox ? "list: the Sandbox's worlds" : "list: the maps");
    list.className = "mlist";
    list.setAttribute("role", "listbox");
    for (const m of this.sandbox ? SANDBOX_WORLDS.map((w) => ({ name: `sandbox_${w}`, title: w })) : this.shown()) {
      const it = document.createElement("button");
      it.className = `it${m.name === this.map ? " on" : ""}`;
      it.dataset.el = `skirmishMap_${m.name}`;
      it.setAttribute("role", "option");
      it.setAttribute("aria-selected", String(m.name === this.map));
      it.title = m.title;
      it.style.height = `${Math.round(p.itemH)}px`;
      it.append(word(f.std, m.title, fitScale(f.std, m.title, p.scale.item, p.list.w - 10)));
      it.onclick = () => this.choose(m.name);
      list.append(it);
    }
    list.scrollTop = this.listTop;
    const pic = this.map ? this.pictures.get(this.map) : null;
    this.drawn = { frames, chips, picture: null };
    if (pic) {
      const img = add(document.createElement("img"), p.picture, "skirmishPicture", "picture: the chosen map");
      img.className = "pic";
      img.src = pic.url;
      img.alt = "";
      this.drawn.picture = p.picture;
    }

    // Start and Cancel.
    button(tr("Go!"), font(p.fonts.go), p.scale.go, p.go, "skirmishGo", () => this.go(), !this.map);
    button(tr("Cancel"), font(p.fonts.go), p.scale.go, p.cancel, "skirmishCancel", () => this.done(null));
  }

  /** A map chosen: its picture (loaded once; a sandbox has none), Start awake. */
  private async choose(name: string) {
    this.map = name;
    if (!this.sandbox && !this.pictures.has(name)) {
      this.pictures.set(name, null);
      const b = await this.files(`gui/docpix/${name}.png`).catch(() => null);
      if (b)
        try {
          const blob = new Blob([b as BlobPart], { type: "image/png" });
          this.pictures.set(name, { url: URL.createObjectURL(blob), bitmap: await createImageBitmap(blob) });
        } catch {
          // no picture: the list alone
        }
    }
    this.again();
  }

  private go() {
    if (!this.map) return;
    if (this.room) {
      const title = this.maps.find((m) => m.name === this.map)?.title ?? this.map;
      const seats = this.seats.map((st) => ({ ...st }));
      return this.done(skirmishScenario({ mode: this.mode, map: this.map, gnomes: this.gnomes, seats }), [this.modeWord(), title, `${this.tr("Dwarves")} ${this.gnomes}`].join(" · "));
    }
    if (this.sandbox) this.done(sandboxScenario({ world: this.map.slice("sandbox_".length) as SandboxWorld, gnomes: this.gnomes, race: this.seats[0].race }));
    else this.done(skirmishScenario({ map: this.map, gnomes: this.gnomes, seats: this.seats.map((st) => ({ ...st })) }));
  }

  /**
   * Counter Wiggles with every person on one side would be won at its first look (nobody against them): the page then
   * shares them out, every other person a Terror (ours: the original's page leaves its teams "-", everyone a Counter,
   * until the host presses them).
   */
  private shareSides() {
    if (!this.room || this.mode !== "CW") return;
    const people = this.seats.filter((st) => st.style === "player");
    if (people.length > 1 && new Set(people.map(cwSide)).size === 1) people.forEach((st, i) => (st.team = i % 2 ? 0 : -1));
  }

  /** A room's Modus in the host page's own words. */
  private modeWord() {
    return (ROOM_MODES.find((m) => m.mode === this.mode) ?? ROOM_MODES[0]).word;
  }

  /** Drawn again after a press (the same layout). */
  private again() {
    if (this.last) this.layout(this.last.L, this.last.W, this.last.H);
  }

  /** The window's frames, numbers and picture onto a screenshot (the words are the menu's to draw). */
  paint(g: CanvasRenderingContext2D, box: (el: Element) => readonly [number, number, number, number]) {
    g.strokeStyle = "rgb(100,100,100)";
    g.lineWidth = 1;
    for (const el of this.el.querySelectorAll(".fr")) {
      const [x, y, w, h] = box(el);
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
    for (const el of this.el.querySelectorAll<HTMLElement>(".chip")) {
      const [x, y, w, h] = box(el);
      g.fillStyle = el.style.background;
      g.fillRect(x, y, w, h);
    }
    for (const el of this.el.querySelectorAll<HTMLElement>(".it")) {
      const [x, y, w, h] = box(el);
      g.fillStyle = getComputedStyle(el).backgroundColor;
      g.fillRect(x, y, w, h);
    }
    const img = this.el.querySelector<HTMLImageElement>(".pic");
    const pic = this.map ? this.pictures.get(this.map) : null;
    if (img && pic) g.drawImage(pic.bitmap, ...box(img));
  }

  destroy() {
    removeEventListener("keydown", this.keys);
    for (const p of this.pictures.values()) if (p) URL.revokeObjectURL(p.url), p.bitmap.close();
    this.el.remove();
  }
}

interface Plan {
  /** The words' scales: the Modus / Zwerge labels, their values, the seats' headers and cells, the list's rows,
   * Start / Cancel, the seats' numbers. */
  scale: { label: number; value: number; head: number; cell: number; item: number; go: number; chip: number };
  fonts: { label: "huge" | "big"; value: "bigbig" | "big"; go: "huge" | "big" };
  modeLabel: Box;
  modeValue: Box;
  gnomesLabel: Box;
  gnomesValue: Box;
  frames: Box[];
  head: [Box, Box, Box];
  rows: { chip: Box; style: Box; clan: Box; team: Box }[];
  list: Box;
  itemH: number;
  picture: Box;
  go: Box;
  cancel: Box;
}

/** A word's scale, made smaller where it would spill out of its box's width (a long Polish or Russian line). */
/** A pressable word's least width on a phone (a thumb's). */
const TOUCH = 48;
/** The words' scales on a phone (both ways round), `s` its rows' own scale. */
const phoneScale = (s: number): Plan["scale"] => ({ label: 0.62 * s, value: 0.86 * s, head: 0.86 * s, cell: 0.95 * s, item: 1.45, go: 0.78 * s, chip: s });

function fitScale(font: Kft | null, text: string, scale: number, width: number): number {
  const w = font ? lineWidth(font, text) : null;
  return w && w * scale > width - 4 ? Math.max(scale * 0.6, (width - 4) / w) : scale;
}

/** A cell's box kept clear of a chip on its left (the original's style word is centred over the number's place). */
function clearOf(cell: Box, chip: Box, next: Box): Box {
  const x = Math.max(cell.x, chip.x + chip.w + 2);
  return { x, y: cell.y, w: Math.min(cell.x + cell.w, next.x - 2) - x, h: cell.h };
}
