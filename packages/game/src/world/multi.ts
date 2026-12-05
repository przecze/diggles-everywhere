// Skirmish's and multiplayer's maps (docs/multiplayer.md), as the original's GameScripts/multiplayer.tcl makes them:
// a map's own script (GameScripts/multi_*.tcl) sets its size (`map_size`), its world (`Zone`), how much of the area the
// level generator fills (`TempRatio`) and its templates (`temp_list`: `{x y name}` at places in the area 16 in from the
// map's corner, and one `{mat {type x y w h} ...}` of stone); the generator grows the world's own caves from those
// (`lg_tp_addtemplatesets " $Zone.Std "`, `lg_set_templateratio 0 $TempRatio 1.0`, `lg_set_area 16 16 W-16 H-16`, each
// template `lg_add_preset`, `lg_start`) and mp_tools.tcl apply_level stamps the stone (`sm_draw_stone -matlist 16 16`)
// and then every template. Pure but for the owner's files.
import { nextRandom } from "@app/kit";
import { type Catalog, growMap } from "./growth.ts";
import { type Files, type Level, type Stamp, type Words, composeLevel, levelOf, matStone, tclList } from "./level.ts";

/** The worlds a map is made in (`set Zone`; the skirmish window's Landschaft: Urwald, Schwefel, Kristall, Lava). */
export type Zone = "Urwald" | "Metall" | "Kristall" | "Lava";
export const ZONES: Zone[] = ["Urwald", "Metall", "Kristall", "Lava"];

/**
 * The original's maps, in its GameScripts folder's order (the setup window lists the files whose name starts `multi_`,
 * a Deathmatch's those with `_dm_`, CounterWiggles' those with `_cw_`: the engine's strings). Their names say little
 * (multi_dm_kris_2p_001 is a jungle map): each script's first line has its own title.
 */
export const MP_MAPS = [
  "multi_dm_kris_2p_001",
  "multi_dm_kris_4p_001",
  "multi_dm_kris_4p_002",
  "multi_dm_kris_8p_001",
  "multi_dm_lava_2p_001",
  "multi_dm_lava_4p_001",
  "multi_dm_lava_4p_002",
  "multi_dm_lava_8p_001",
  "multi_cw_001",
  "multi_cw_002",
  "multi_cw_003",
  "multi_cw_004",
  "multi_cw_005",
  "multi_cw_006",
] as const;
export const mapScript = (name: string) => `data/gamescripts/${name}.tcl`;
/** A map's picture in the setup window (data/gui/docpix/<map>.tga, the engine). */
export const mapPicture = (name: string) => `data/gui/docpix/${name}.tga`;

export interface MpMap {
  /** Its file's name (GameScripts/<name>.tcl). */
  name: string;
  /** Its own title, the script's first line (`// 2P_urwald_n`, `// de_Twisted_Paths`). */
  title: string;
  w: number;
  h: number;
  zone: Zone;
  /** TempRatio: the share of the area the generator aims to fill. */
  ratio: number;
  /** Its templates at their places, world tiles (the area's corner, 16 16, added). */
  temps: [string, number, number][];
  /** Its undiggable stone, world tiles [x, y, w, h] (Level.mat). */
  mat: [number, number, number, number][];
  /** The seats its start templates are for (a start template's name ends in its seat: multi_urw_start_010_b_1). */
  seats: number[];
}

/** The area's corner: presets and stone are placed from it (`lg_set_area 16 16 ...`, `sm_draw_stone -matlist 16 16`). */
const AREA = 16;
/** A start template's seat (mpinit.tcl create_starttemplatelist: owner0 .. owner7). */
export const startSeat = (name: string) => {
  const m = /^multi_\w+?_start_\d+_[a-z]_(\d)$/i.exec(name);
  return m ? Number(m[1]) : -1;
};

/** A map's script read (multi_*.tcl): its title, size, world, ratio, templates and stone. */
export function parseMpMap(name: string, tcl: string): MpMap | null {
  const text = tcl.replace(/\r/g, "");
  const size = /set\s+map_size\s+"(\d+)\s+(\d+)"/.exec(text);
  const zone = /set\s+Zone\s+"(\w+)"/.exec(text)?.[1] as Zone | undefined;
  const at = text.search(/set\s+temp_list\s*\{/);
  if (!size || !zone || !ZONES.includes(zone) || at < 0) return null;
  const list = tclList(text.slice(at))[2];
  if (!Array.isArray(list)) return null;
  const temps: [string, number, number][] = [];
  const mat: [number, number, number, number][] = [];
  for (const item of list) {
    if (!Array.isArray(item)) continue;
    if (item[0] === "mat") {
      // sm_draw_stone -matlist: type 0 is the undiggable stone, put 16 in and grown by 2 at its far edges (its rect is
      // the stone's corner points); type 2, rock as the map's own, leaves the earth as it is.
      for (const r of item.slice(1) as Words[]) {
        const [type, x, y, w, h] = r.map(Number);
        if (type === 0 && w > 0 && h > 0) mat.push([x + AREA, y + AREA, w + 2, h + 2]);
      }
      continue;
    }
    const [x, y, n] = item;
    if (typeof n === "string" && Number.isFinite(Number(x)) && Number.isFinite(Number(y))) temps.push([n.replace(/\.tcl$/, ""), Number(x) + AREA, Number(y) + AREA]);
  }
  const seats = [...new Set(temps.map(([n]) => startSeat(n)).filter((k) => k >= 0))].sort((a, b) => a - b);
  const title = /^\s*\/\/\s*(\S+)/.exec(text)?.[1] ?? name;
  return { name, title, w: Number(size[1]), h: Number(size[2]), zone, ratio: Number(/set\s+TempRatio\s+([\d.]+)/.exec(text)?.[1] ?? 0.3), temps, mat, seats };
}

export async function loadMpMap(files: Files, name: string): Promise<MpMap | null> {
  const bytes = await files(mapScript(name)).catch(() => null);
  return bytes ? parseMpMap(name, new TextDecoder("latin1").decode(bytes)) : null;
}

/** The pieces every world grows from and the multiplayer templates, one catalog (multiplayer.tcl `sm_add_zone` × 4). */
export function mpCatalog(zones: Catalog[], multi: Catalog | null): Catalog {
  const seen = new Set<string>();
  const pieces = [...zones.flatMap((c) => c.pieces), ...(multi?.pieces ?? [])].filter((p) => !seen.has(p.n) && !!seen.add(p.n));
  return { v: Math.min(...zones.map((c) => c.v ?? 1)), filter: zones[0]?.filter ?? [], pieces, temps: [], groups: {} };
}

/** Tiles of the map kept round its templates and its stone (the window the game plays on; beyond lies only earth). */
const MARGIN = 8;

/**
 * A prebuilt map's level: the generator's run from its templates (the seed's dice), the stone and every template
 * stamped. A run that fails (a template that can't stand where it is put, a door no piece closes) leaves the map as
 * its maker laid it. Null without the owner's files.
 */
export async function mpLevel(files: Files, map: MpMap, cat: Catalog, seed: number): Promise<(Level & { grown: number; why: string }) | null> {
  let r = seed | 0 || 1;
  const rand = () => {
    const [v, next] = nextRandom(r);
    r = next;
    return v;
  };
  const run = growMap(cat, map.zone, map.temps, map, map.ratio, rand);
  const placed = run.pieces.length ? run.pieces : map.temps;
  const stamps: Stamp[] = placed.map(([name, x, y]) => ({ name, x, y }));
  const window = (st: Stamp[]) => {
    const xs = [...st.map((t) => t.x), ...map.mat.map((m) => m[0])];
    const ys = [...st.map((t) => t.y), ...map.mat.map((m) => m[1])];
    const xe = [...st.map((t) => t.x + (t.w ?? 0)), ...map.mat.map((m) => m[0] + m[2])];
    const ye = [...st.map((t) => t.y + (t.h ?? 0)), ...map.mat.map((m) => m[1] + m[3])];
    const x0 = Math.max(0, Math.min(...xs) - MARGIN);
    const y0 = Math.max(0, Math.min(...ys) - MARGIN);
    return { x0, y0, w: Math.min(map.w, Math.max(...xe) + MARGIN) - x0, h: Math.min(map.h, Math.max(...ye) + MARGIN) - y0 };
  };
  const c = await composeLevel(files, stamps, window, matStone(map.mat));
  if (!c) return null;
  return { ...levelOf(c), mat: map.mat, zone: map.zone, grown: placed.length - map.temps.length, why: run.why };
}

// ---- the skirmish window's settings (the engine, docs/engine-re.md "The skirmish window") ------------------------

/** The computer's styles a seat may play (the window's agressiv, normal, defensiv: std_ai.tcl set_ai_style). */
export const STYLES = ["aggressive", "normal", "defensive"] as const;
export type Style = (typeof STYLES)[number];
/** The clans a seat may be (the window's Clan column: Wiggle, Voodoo, Knocker, Brain, Vampyr; the gnomes' race 0..4). */
export const RACES = ["Wiggle", "Voodoo", "Knocker", "Brain", "Vampyr"] as const;
/** The window's seats (its four rows: the player and three computer seats, multiplayer.tcl's `for {set i 1} {$i < 4}`). */
export const SKIRMISH_SEATS = 4;
/** The window's Zwerge: how many gnomes each seat begins with (the engine: 5 at first, a press one more, past 10
 * back to 5; a start template has ten start points). A scenario may say fewer (the tests' small games). */
export const GNOME_COUNTS = [5, 6, 7, 8, 9, 10];

/**
 * GameObserver's modes (`Init $GameMode`): SM the skirmish (one person against the computer, New game's window); a
 * room's games of seats, Host game's Modus: DM "Death Match", CF "Capture The Flag", CW "Counter Wiggles" (ours
 * CounterDiggles, as the installer's English pages call it).
 */
export type Mode = "SM" | "DM" | "CF" | "CW";
/** Each mode's name in English (a game's title in Load game's list; the rooms' kinds say the same: rules.ts `rooms`). */
export const MODE_TITLE: Record<Mode, string> = { SM: "Skirmish", DM: "Deathmatch", CF: "Capture the Flag", CW: "CounterDiggles" };
/** The scenario's first word for each mode. */
const MODE_WORD: Record<Mode, string> = { SM: "skirmish", DM: "dm", CF: "cf", CW: "cw" };
/** A room's modes in the order the host page's Modus steps through them (the engine's values: Counter Wiggles,
 * Capture The Flag, Death Match), and the engine's own words for them. */
export const ROOM_MODES: { mode: Mode; word: string }[] = [
  { mode: "CW", word: "Counter Wiggles" },
  { mode: "CF", word: "Capture The Flag" },
  { mode: "DM", word: "Death Match" },
];
/** The maps a mode lists (the engine: the GameScripts files with `_cw_` in their name in
 * CounterWiggles, with `_dm_` in the others). */
export const modeMaps = (mode: Mode): string[] => MP_MAPS.filter((m) => m.includes(mode === "CW" ? "_cw_" : "_dm_"));
/**
 * A seat's side in CounterWiggles (InitPlayerData's CWPlayerTeams, multiplayer.tcl's PlayerCWTeam_i): a person's is
 * (team + 1) % 2, 0 the CounterDiggles and 1 the Terrors (the host page's team cell says "Counters" or "Terrors" by the
 * same sum: "-", which is −1, and the odd teams the Counters, 0 and 2 the Terrors); the computer's and an empty seat's
 * none (−1: they get no gnomes).
 */
export const cwSide = (st: SkirmishSeat | undefined): number => (st?.style === "player" ? (((st.team + 1) % 2) + 2) % 2 : -1);
/** A room's game has eight seats (`net playerdata`: PlayerType 0 nobody, 1 a person, 2 the computer); the skirmish
 * window four. */
export const MP_SEATS = 8;

export interface SkirmishSeat {
  /** A person's seat (the skirmish's player), the computer's style, or nobody's (PT_None: its start's gnomes stand
   * there, nobody plays them). */
  style: Style | "player" | "none";
  /** Its clan (race 0..4). */
  race: number;
  /** Its team (0..3), -1 for none (the window's "-": every seat its own): seats of one team are allies (our reading of
   * the window's Team column). */
  team: number;
}

export interface Skirmish {
  mode: Mode;
  map: string;
  /** Zwerge. */
  gnomes: number;
  /** A skirmish's: seat 0 the player's, 1..3 the computer's. A room's: its eight, as its seats were when it began. */
  seats: SkirmishSeat[];
}

const STYLE_CODE: Record<SkirmishSeat["style"], string> = { player: "p", aggressive: "a", normal: "n", defensive: "d", none: "x" };

/** The window's choice as a new game's scenario ("skirmish:<map>:<gnomes>:<seats>", "dm:..." a room's Deathmatch, "cf:..."
 * its Capture the Flag, "cw:..." its CounterDiggles; a seat as its style's letter, its clan and its team, no team digit
 * for none): what the game is made from, kept in the save. */
export const skirmishScenario = (k: Omit<Skirmish, "mode"> & { mode?: Mode }) =>
  `${MODE_WORD[k.mode ?? "SM"]}:${k.map}:${k.gnomes}:${k.seats.map((st) => `${STYLE_CODE[st.style]}${st.race}${st.team >= 0 ? st.team : ""}`).join("-")}`;

/**
 * A skirmish's or a room's settings from its scenario, or null when it is none. A skirmish's seat or the gnomes left
 * out take the window's defaults (the engine: every computer seat normal, every seat clan 0 and no team; five
 * gnomes); a room's seat left out is nobody's until the room's seats say who plays it (roomSeats).
 */
export function parseSkirmish(scenario: string | undefined): Skirmish | null {
  const m = /^(skirmish|dm|cf|cw):([\w]+)(?::(\d+))?(?::([\w-]*))?$/.exec(scenario ?? "");
  if (!m) return null;
  const mode = ((Object.keys(MODE_WORD) as Mode[]).find((k) => MODE_WORD[k] === m[1]) ?? "SM") as Mode;
  const codes = (m[4] ?? "").split("-").filter(Boolean);
  const seats: SkirmishSeat[] = [];
  for (let k = 0; k < (mode === "SM" ? SKIRMISH_SEATS : MP_SEATS); k++) {
    const c = /^([pandx])([0-4])([0-3])?$/.exec(codes[k] ?? "");
    const style = (Object.keys(STYLE_CODE) as SkirmishSeat["style"][]).find((st) => STYLE_CODE[st] === c?.[1]);
    const race = c ? Number(c[2]) : 0;
    const team = c?.[3] !== undefined ? Number(c[3]) : -1;
    if (mode !== "SM") seats.push({ style: style ?? "none", race, team });
    else seats.push(k === 0 ? { style: "player", race, team } : { style: style && style !== "player" && style !== "none" ? style : "normal", race, team });
  }
  const gnomes = Math.max(1, Math.min(10, Number(m[3] ?? 5) || 5));
  return { mode, map: m[2], gnomes, seats };
}

/** Whether a seat is the computer's (one of its styles). */
export const computerSeat = (st: SkirmishSeat | undefined) => !!st && st.style !== "player" && st.style !== "none";

/**
 * A room's seats as they are when it begins (the host's mpStart: the people's seats first, the computer's last): a
 * person's seat is theirs ("player"), an empty one nobody's, the computer's its style as the window set it (normal if it
 * set none); seats past the room's nobody's. Each keeps the clan and team the window gave it. A skirmish's stay as
 * they are.
 */
export function roomSeats(k: Skirmish, players: readonly { controller: string }[]): Skirmish {
  if (k.mode === "SM") return k;
  const seats = k.seats.map((st, i): SkirmishSeat => {
    const c = players[i]?.controller;
    return { ...st, style: c === "human" ? "player" : c === "ai" ? (computerSeat(st) ? st.style : "normal") : "none" };
  });
  return { ...k, seats };
}

/**
 * The seats the rules keep as players (State.players): a skirmish's player alone (its computer seats are clans); a
 * room's seats up to its first computer one (the people's, and those nobody took), each owner number its seat's.
 */
export function versusPlayers<P extends { controller: string }>(k: Skirmish, players: readonly P[]): P[] {
  if (k.mode === "SM") return players.slice(0, 1);
  const ai = players.findIndex((p) => p.controller === "ai");
  return players.slice(0, ai < 0 ? players.length : Math.max(1, ai));
}
