// The level the rules play on, made from the owner's files before a game starts (the view's `prepare` slot puts it
// into GameSetup.options.level, so the rules stay pure and a save carries it). Without the files a small level of
// the same shape is generated instead, so the platform's checks, sims and scenes run anywhere.
//
// Per tile the rules keep one byte (see TILE): open or solid, and a solid tile's material as the original's
// `tile+0x18 & 3` (re: Diggles-Unity Docs/DIGGING_MECHANIC.md §2): PMP terrain 2 → earth, 3 → sand, 4 → granite
// (never dug), 5 → open scape; outside every template the map's default, earth.
import { nextRandom } from "@app/kit";
import { MAP, stoneAt, stoneBands } from "./growth.ts";
import { BUILDINGS, isLadder, isLift } from "../jungle/data.ts";
import { type Bdb, type World, compose, parseBdb, parseL2m, parsePmp, templateLayer2, templateObjects, templatePmp } from "./terrain.ts";

export type Files = (name: string) => Promise<Uint8Array | null>;

/** A tile's byte in Level.tiles: OPEN, or a solid material. */
export const TILE = { OPEN: 0, EARTH: 1, SAND: 2, GRANITE: 3 } as const;

export interface LevelObject {
  cls: string;
  x: number;
  y: number;
  z: number;
  rot: number;
  /** A mushroom's age from the editor (`Editor_Set_Info {{age N}}`). */
  age?: number;
  /** A boulder's stones from the editor (brocken.tcl `Editor_Set_Info {{inhalt N}}`; 30 without). */
  content?: number;
  /**
   * A monster's range of the player's aggressivity it shows up for (`Editor_Set_Info {{aggr min} {aggrmax max}}`;
   * aggr_events.tcl deletes it 0.2 s after it is made when the player's value is outside; unset ends -2 and 2).
   */
  aggr?: [number, number];
  /**
   * A room's fog lifter (infoobjs.tcl Info_Fog_Aufdecker): while a gnome is inside the box `xr + pre` by `yr + pre`
   * around it, it lights `xr` by `yr` for that gnome's player. `grey`: it only uncovers the black fog of that box
   * (remove_black_fog); `owner`: only that player's gnomes count ("any" unset); `repeat`: how many checks it has left
   * (-1 for ever); `sight` 0 gives the engine a negative range.
   */
  lift?: { pre: number; xr: number; yr: number; sight: number; repeat: number; grey?: true; owner?: number; link?: string; asleep?: true };
  /**
   * A flamethrower of the lava world (Lavawelt.tcl FlammenwerferK `Editor_Set_Info {{dir right} {activetime 6}
   * {pausetime 5}}`): which way it spits, how many seconds it burns and how many it rests (-1: for ever).
   */
  flame?: { dir: "left" | "right"; on: number; off: number };
  /** A spot in Fenris's cave (fenris.tcl Info_Fenris `{type walkarea|chairstanding|chairsitting|bath}`). */
  role?: string;
  /** The dragon mother of the lava world (drache.tcl `Editor_Set_Info {{Drachenmama true}}`), not the metal world's dragon. */
  mama?: true;
  /** A book's possible gains (Schatzbuch Editor_Set_Info {{exp_Holz 0.03} ...}: one is drawn when it is made). */
  gains?: [string, number][];
  /** The template's `set_owner` when it names a clan (1..7: the original's computer clans, e.g. the voodoo camp's). */
  owner?: number;
  /** A building placed in its box (`set_boxed $objhandle true`): a find, not a standing building. */
  boxed?: boolean;
  /** A building of nobody's (`set_owner $objhandle -1`; owner 0, the player's, has neither): the world's own. */
  world?: boolean;
  /** A building standing as the player's own (`set_owner $objhandle 0`, not in its box): the place of death's campfire
   * (unq_tod, story.tcl GameOver), a multiplayer start's. A ladder or a lift of the player's is placed as one anyway. */
  mine?: boolean;
  /** A building's hit points from the editor (`Editor_Set_Info {{hitpoints 0.1}}`: the hermit's farm, half burnt down). */
  hp?: number;
  /** A tournament spectator's place on the stands (actors.tcl Zuschauer `Editor_Set_Info {{status sit}}`, else standing). */
  status?: "sit" | "stand";
  /** A PseudoZwerg's gender from the editor (`Editor_Set_Info {{gender male}}`). */
  female?: boolean;
  /** A switch's or a door's unique name, a switch's target door and mode (switcher.tcl Editor_Set_Info {{name ..}
   * {switchmode toggle} {target ..}}: once, toggle, nohold or `hold 5`); a door's mode is the one it gives the switches it
   * pairs with (doors.tcl remotemode). */
  name?: string;
  target?: string;
  mode?: string;
  /** What a switch's press does to doors by name (switcher.tcl `multi {{open Tuer_tit_1} {close Tuer_tit_2}}`, or a
   * `cmd` that calls find_door: schalten and oeffnen open, schliessen shuts). */
  ops?: ["open" | "close", string][];
  /** The scene its first press plays instead (`fcmd {call_method_static Trigger_swf_120_Ex create}`). */
  fseq?: string;
  /** Its `cmd` works only out of the water (`if {![isunderwater ...]}`: Tit_heck's button). */
  dry?: true;
  /** A door's switches (doors.tcl): by name (`switcherlist`), how far it looks for them and how many it takes
   * (`switcherrange`, default 5; `switchercnt`, default 1), none at all (`swc 1`: its script works it), standing open
   * from the start (`init open`). */
  switchers?: string[];
  reachSw?: number;
  countSw?: number;
  swc?: true;
  startOpen?: true;
  /** The gatekeeper waiting at the metal gate, hidden until she is freed (Torwaechterin `{untereTW 1}`). */
  lower?: boolean;
  /** A water source's (wasser.tcl Wasser, Wasserabsaug, WasserTrans: `{vpf ..} {volume ..} {height ..} {type in|out}`). */
  vpf?: number;
  volume?: number;
  height?: number;
  wtype?: string;
  /** A troll's occupation and how far it looks, its bed's floor (troll_init: get_info occupation, scanrange, floor). */
  occ?: string;
  /** A troll's skin, the frame of its texture list (troll_init: get_info texture, less one; none for 0). */
  skin?: number;
  scan?: number;
  floor?: number;
  /** What a troll holds (troll_init: get_info weapon, shield; linked to its hands 0 and 1). */
  weapon?: string;
  shield?: string;
  /**
   * A troll guard's round (t_procs.tcl get_posinfo): on the troll its `walkorder`; on an Info_Pos_Troll of its name the
   * point's number, how far round it the guard stops (`range`), where it goes on from there (`walk`: chances of a
   * hundred and the point's number; what is left of the hundred goes on along the walkorder) and what it does there
   * (`actions`: chances and the act with its arguments, t_procs.tcl TR_*). An Info_Alarm_Troll of its name is where it
   * raises the alarm.
   */
  order?: number[];
  nr?: number;
  reach?: number;
  walk?: [number, number][];
  acts?: [number, string, ...(number | string)[]][];
  /** Which of the rail cave's four pieces an Info_Lore_Waypoint marks (`Editor_Set_Info {{template 001}}`). */
  tpl?: number;
  /**
   * A mirror stand of the Lorelei's riddle (Lorelei.tcl Reflektor `Editor_Set_Info {{n e} {s e} {e s} {w s} {destroy
   * Lorelei} {firstreflektor yes}}`): where a beam that comes in from each side goes on to while a crystal hangs in
   * it, the class whose things the beam destroys when it reaches this stand, and the stand the collector's beam starts at.
   */
  turn?: Partial<Record<"n" | "s" | "e" | "w", "n" | "s" | "e" | "w">>;
  destroy?: string;
  first?: boolean;
  /** A spider's way, what has it drop from its ceiling, how far it watches and explores (spinne.tcl Editor_Set_Info
   * `type`, `fallon`, `baserange`, `explorerange`): as the template has them, the rules fill in the rest. */
  spider?: { way?: string; fallon?: string; range?: number; explore?: number };
  /** A dead spider's start (Spinne_tot `init`: random, the default; erz, its shell at once; anything else, a body). */
  init?: string;
  /** A waypoint of the giant elf's round (riesenelfe.tcl Info_Riesenelfe_Waypoint `Editor_Set_Info {{wp 0}}`: its number). */
  wp?: number;
  /** A horizon zone the editor set the numbers of (infoobjs.tcl Info_Fog: `{r .3} {g .4} {b .5} {depth 64} {size 100}`,
   * horizon_set with 0.5, 5 and 15 for what it lacks): the giant elf's castle in its blue haze. */
  horizon?: { rgb: [number, number, number]; depth: number; size: number };
}

export interface Level {
  /** Where this window sits on the original's map (tiles): the view adds it to draw. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** One TILE value per tile, row by row, as a string of digits (compact in saves). */
  tiles: string;
  /** Per open tile, how far down its floor is, in eighths of a tile (8 = the tile's bottom edge); a string of hex digits. */
  floor: string;
  /** Per tile "1" where the level's own open space is a cave's depth (its back wall deep, z under 10): buildings may
   * stand there; a tunnel's shallow back wall doesn't hold one. Missing: none. */
  deep?: string;
  objects: LevelObject[];
  /** "files" when built from the owner's files, "generated" otherwise. */
  source: "files" | "generated";
  /** The templates it was put together from (the view draws the same world). */
  stamps?: Stamp[];
  /**
   * The seed the original's stone bands are drawn with (growth.ts stoneBands: the world's border and the start's
   * funnel), on a level that is the whole map's width and grows as you dig; absent: neither (an older level's window).
   */
  stone?: number;
  /** No funnel among the stone bands (a sandbox's level: `sm_draw_stone -border` alone, world/sandbox.ts). */
  funnel?: false;
  /**
   * A multiplayer map's stone (its `mat` list, mp_tools.tcl apply_level: `sm_draw_stone -matlist 16 16`): rects of
   * undiggable rock, world tiles [x, y, w, h], painted before the templates (world/multi.ts).
   */
  mat?: [number, number, number, number][];
  /** A multiplayer map's world (its script's `set Zone`: Urwald, Metall, Kristall, Lava): the whole map is of it. */
  zone?: string;
}

/** A template stamped into the world at (x, y) tiles: `data/templates/<name>.tcl` places its blocks and objects. */
export interface Stamp {
  name: string;
  x: number;
  y: number;
  /** Its size in tiles (the pmp's), when known. */
  w?: number;
  h?: number;
}

/** Campaign.tcl: `set temppos {208 0}; call templates/tcl/urw_unq_start.tcl` on a 512 × 640 map. */
export const START: Stamp = { name: "urw_unq_start", x: 208, y: 0 };
/**
 * Campaign.tcl: `set temppos {30 23}; call templates/tcl/urw_unq_hoehlenmalerei.tcl`, the cave painting far to the left
 * in the stone: the spider's place (its Info_Pos_Spinne is where Trigger_Gleipnir's urw_6a looks).
 */
export const PAINTING: Stamp = { name: "urw_unq_hoehlenmalerei", x: 30, y: 23 };
const tclOf = (name: string) => `data/templates/${name}.tcl`;
/** Tiles of earth kept around the stamped templates. */
const MARGIN = 8;
/**
 * The richest of the three detail levels (BlockDB0/1/2; the aux tables are the same in all three): only its meshes
 * have the walls' ledges, the rectangular jogs along a found shaft that the original shows at full detail (the owner
 * 2026-11-13 17:07: "the original discovered shaft has ragged edges"); the middle one draws those walls as one plain
 * face (block 149: 4 + 4 vertices against 8 + 3 + 9).
 */
export const BLOCKS = "data/blockdb2.bdb";

/** A Tcl list as nested arrays of words (`{a 1 {2 3}}` → ["a", "1", ["2", "3"]]). */
export type Words = (string | Words)[];
/** The doors that take switches (the classes that call doors.tcl: tuerundtor.tcl, Lavawelt.tcl Tuer_LavaK). */
const DOOR_INFO = /^(Tuer_kaserne|Tuer_metall|Tuer_verlies|Tuer_kristall|Tuer_LavaK|Gefaengnis_gitter_[ab])$/;

/**
 * A switch's or a door's editor settings (switcher.tcl, doors.tcl Editor_Set_Info): its mode, a press's door work (the
 * `multi` list, or a `cmd` calling find_door), its first press's scene, and a door's switchers (by name, range, count,
 * none) and start.
 */
function switchDoorInfo(info: string): Pick<LevelObject, "mode" | "ops" | "fseq" | "dry" | "switchers" | "reachSw" | "countSw" | "swc" | "startOpen"> {
  const out: ReturnType<typeof switchDoorInfo> = {};
  const words = (w: string | Words): string[] => (Array.isArray(w) ? w.flatMap(words) : [w]);
  for (const e of tclList(info)) {
    if (!Array.isArray(e) || typeof e[0] !== "string") continue;
    const [key, v] = e;
    if (key === "switchmode" && v !== undefined) out.mode = words(v).join(" ");
    // (A multi list is `hold 5` and predefined, as a switchmode is: the later of the two counts.)
    else if (key === "multi" && Array.isArray(v)) (out.mode = "hold 5"), (out.ops = v.filter((x): x is Words => Array.isArray(x)).map((x) => [x[0] === "close" ? "close" : "open", String(x[1])] as ["open" | "close", string]));
    else if (key === "fcmd" && v !== undefined) {
      const seq = words(v).map((w) => /^Trigger_(\w+)_Ex$/.exec(w)?.[1]).find(Boolean);
      if (seq) out.fseq = seq;
    } else if (key === "switcherlist" && v !== undefined) out.switchers = words(v);
    else if (key === "switcherrange" && typeof v === "string") out.reachSw = Number(v);
    else if (key === "switchercnt" && typeof v === "string") out.countSw = Number(v);
    else if (key === "swc" && v === "1") out.swc = true;
    else if (key === "init" && v === "open") out.startOpen = true;
  }
  // A cmd's door work: `call_method [find_door Tuer_Swf_Sink1] schalten ...`, oeffnen, schliessen.
  const cmd = /\{cmd\s/.test(info);
  if (cmd) {
    const ops = [...info.matchAll(/find_door\s+(\w+)\\?\]\s+(schalten|oeffnen|schliessen)/g)].map((m) => [m[2] === "schliessen" ? "close" : "open", m[1]] as ["open" | "close", string]);
    if (ops.length) out.ops = [...(out.ops ?? []), ...ops];
    if (/isunderwater/.test(info) && ops.length) out.dry = true;
  }
  return out;
}

export function tclList(text: string): Words {
  const root: Words = [];
  const open: Words[] = [root];
  for (const m of text.matchAll(/[{}]|[^\s{}]+/g)) {
    const top = open[open.length - 1];
    if (m[0] === "{") {
      const inner: Words = [];
      top.push(inner);
      open.push(inner);
    } else if (m[0] === "}") open.pop();
    else top.push(m[0]);
  }
  return root;
}

/**
 * What the jungle under the start is drawn from: the tables of Campaign.tcl's `first_level`, read from the owner's
 * file (every `lappend <table> {...}` line that isn't commented out), so the game carries none of them itself.
 */
export interface JunglePlan {
  /** A big cave: its template, its width and how far below its top its doorways are. */
  caves: { name: string; w: number; door: number }[];
  /** Which cave goes left of which, and the drops (tiles below the usual row) that pair may get. */
  pairs: { left: number; right: number; drops: number[] }[];
  /** A piece of the run between the two caves: its name's stem, its width, its row below the run's. */
  links: { stem: string; w: number; dy: number }[];
  /** A run: how far right of the usual column it starts, then its links in order. */
  runs: { shift: number; links: number[] }[];
  /** A piece of the passages under the run: its stem and the letters it comes in. */
  passages: { stem: string; letters: string }[];
  /** The passage chains (piece, dx, dy from the chain's anchor) for a run that starts with the narrow link... */
  chainsNear: [number, number, number][][];
  /** ...and for one where it comes later. */
  chainsFar: [number, number, number][][];
}

export const CAMPAIGN = "data/scripts/gameplay/campaign.tcl";

export function parseJunglePlan(tcl: string): JunglePlan | null {
  const from = tcl.indexOf("proc first_level");
  if (from < 0) return null;
  const to = tcl.indexOf("\nproc ", from + 1);
  const tables = new Map<string, Words[]>();
  for (const line of tcl.slice(from, to < 0 ? undefined : to).split("\n")) {
    const m = /^\s*lappend\s+(\w+)\s+(\{.*\})/.exec(line);
    if (!m) continue;
    const row = tclList(m[2])[0] as Words;
    tables.set(m[1], [...(tables.get(m[1]) ?? []), row]);
  }
  const rows = (name: string) => tables.get(name) ?? [];
  const n = (w: string | Words) => Number(w);
  const chain = (row: Words) => (row as Words[]).map((c) => [n(c[0]), n(c[1]), n(c[2])] as [number, number, number]);
  const plan: JunglePlan = {
    caves: rows("cavelist").map((r) => ({ name: String(r[0]), w: n(r[1]), door: n(r[2]) })),
    pairs: rows("comblist").map((r) => ({ left: n(r[0]), right: n(r[1]), drops: (r[2] as Words).map(n) })),
    links: rows("tunnlist").map((r) => ({ stem: String(r[0]), w: n(r[1]), dy: n(r[2]) })),
    runs: rows("conlist").map((r) => ({ shift: n(r[0]), links: r.slice(1).map(n) })),
    passages: rows("vodolist").map((r) => ({ stem: String(r[0]), letters: String(r[1]) })),
    chainsFar: rows("voconlist1").map(chain),
    chainsNear: rows("voconlist2").map(chain),
  };
  return plan.caves.length && plan.pairs.length && plan.runs.length ? plan : null;
}

export async function junglePlan(files: Files): Promise<JunglePlan | null> {
  const bytes = await files(CAMPAIGN).catch(() => null);
  return bytes ? parseJunglePlan(new TextDecoder().decode(bytes)) : null;
}

/** The end pieces a cave's outer doorway may get (urw_gng_021_ on the left, _022_ on the right), by the side drawn. */
const ENDS = { left: ["abdef", "cgih"], right: ["cfkh", "abdeg"] };
/** The gap the run of links fills between the two caves. */
const RUN_W = 24;
/** The narrow link: the passages hang 20 tiles left of it, 4 below. Only two of the urw_gng_002_ pieces exist. */
const NARROW = "urw_gng_013_";
const SHORT = "urw_gng_002_";

/**
 * The jungle under the start: two big caves with their end pieces, a run of links between them and a chain of
 * passages hanging off the run, all chosen by the seed from the plan. (What happens is Campaign.tcl's `first_level`;
 * the original's own random numbers can't be had, so the same choices are made from ours, in its order: the side,
 * the pair, its drop, the run, the chain, then a letter for each piece as it is placed.)
 */
export function jungleLayout(plan: JunglePlan, seed: number): Stamp[] {
  let r = seed | 0 || 7;
  const roll = (n: number) => {
    const [v, next] = nextRandom(r);
    r = next;
    return Math.floor(v * n);
  };
  const any = <T>(of: ArrayLike<T>): T => of[roll(of.length)];

  const side = roll(2);
  const pair = any(plan.pairs);
  const row = START.y + 40 + any(pair.drops);
  const runAt = roll(plan.runs.length);
  const run = plan.runs[runAt];
  // The first third of the runs start with the narrow link, the last third end with it; the middle may hang either.
  const third = plan.runs.length / 3;
  const chain = any(runAt < third ? plan.chainsNear : runAt < 2 * third ? [...plan.chainsFar, ...plan.chainsNear] : plan.chainsFar);
  const col = START.x + 36 + run.shift;

  const out: Stamp[] = [START];
  const put = (stem: string, letters: string, x: number, y: number) => out.push({ name: stem + any(letters), x, y });
  const left = plan.caves[pair.left];
  out.push({ name: left.name, x: col - left.w, y: row - left.door });
  put("urw_gng_021_", ENDS.left[side], col - left.w - 4, row);
  const right = plan.caves[pair.right];
  out.push({ name: right.name, x: col + RUN_W, y: row - right.door });
  put("urw_gng_022_", ENDS.right[side], col + RUN_W + right.w, row);

  let x = col;
  let anchor = { x: col, y: row };
  for (const k of run.links) {
    const link = plan.links[k];
    if (link.stem === NARROW) anchor = { x: x - 20, y: row + 4 };
    put(link.stem, link.stem === SHORT ? "ab" : "abc", x, row + link.dy);
    x += link.w;
  }
  for (const [k, dx, dy] of chain) put(plan.passages[k].stem, plan.passages[k].letters, anchor.x + dx, anchor.y + dy);
  return out;
}

/**
 * The world the stamps make, with each template's script (for its objects) and the window around them: the given
 * one, else the stamps' bounds and a margin of earth. With `stone`, the original's stone bands are painted before the
 * templates (Campaign.tcl: `sm_draw_stone -border`, `-funnel`, then the templates over them).
 */
export async function composeLevel(files: Files, stamps: Stamp[], window?: (stamps: Stamp[]) => { x0: number; y0: number; w: number; h: number }, stone?: number | "all" | ((x: number, y: number) => boolean)) {
  const bdbBytes = await files(BLOCKS).catch(() => null);
  if (!bdbBytes) return null;
  const parts = await Promise.all(
    stamps.map(async (given) => {
      const st: Stamp = { name: given.name, x: given.x, y: given.y };
      const tclBytes = await files(tclOf(st.name)).catch(() => null);
      if (!tclBytes) return null;
      const tcl = new TextDecoder().decode(tclBytes);
      const pmpName = templatePmp(tcl);
      const pmpBytes = pmpName ? await files(pmpName).catch(() => null) : null;
      if (!pmpBytes) return null;
      const l2mName = templateLayer2(tcl);
      const l2mBytes = l2mName ? await files(l2mName).catch(() => null) : null;
      return { st, tcl, pmp: parsePmp(pmpBytes), l2m: l2mBytes ? parseL2m(l2mBytes) : null };
    }),
  );
  // The start must be there; a missing passage is left out (earth stays).
  if (!parts[0]) return null;
  const ok = parts.filter((p): p is NonNullable<typeof p> => !!p);
  for (const p of ok) (p.st.w = p.pmp.w), (p.st.h = p.pmp.h);
  const win = window?.(ok.map((p) => p.st));
  const x0 = win ? win.x0 : Math.max(0, Math.min(...ok.map((p) => p.st.x)) - MARGIN);
  const x1 = win ? win.x0 + win.w : Math.max(...ok.map((p) => p.st.x + p.pmp.w)) + MARGIN;
  const y1 = win ? win.y0 + win.h : Math.max(...ok.map((p) => p.st.y + p.pmp.h)) + MARGIN;
  const bdb = parseBdb(bdbBytes);
  const bands = typeof stone === "number" ? stoneBands() : null;
  // ("all": a wiped map, blank rock wherever nothing was stamped: the end's, finale.ts; a function: a multiplayer map's
  // own stone, matStone.)
  const world = compose(
    ok.map((p) => ({ pmp: p.pmp, l2m: p.l2m, x: p.st.x, y: p.st.y })),
    x0,
    win?.y0 ?? 0,
    x1 - x0,
    y1 - (win?.y0 ?? 0),
    stone === "all" ? () => true : typeof stone === "function" ? stone : bands ? (x, y) => stoneAt(stone as number, x, y, bands) : undefined,
  );
  return { bdb, world, parts: ok };
}

/** Where a multiplayer map's stone is (Level.mat): inside any of its rects. */
export const matStone = (mat: [number, number, number, number][]) => (x: number, y: number) => mat.some(([mx, my, mw, mh]) => x >= mx && y >= my && x < mx + mw && y < my + mh);

/** A sub-cell is open below this height (the scripts' `get_hmap < 13`). */
const OPEN_BELOW = 13;
/** Sub-cells of 64 at a tunnel wall's depth that make a tile's back wall flat enough to climb (nodeGrid `flat`). */
const FLAT_CELLS = 40;

/**
 * A terrain byte's class (the engine re-codes 2 earth, 3 sand, 4 hard, 5 open; docs/engine-re.md "Where you may dig"
 * §1): hard and open rock are never dug (the dig precondition takes sand and earth only). Class 5 is not the sky: it is
 * rock a template paints as scenery, a bridge's deck or a gallery that is walked on and never dug (the giant elf's
 * castle, the crystal brains' ledges, the sulphur bridge).
 */
const material = (terrain: number) => {
  const t = terrain & 0x7f;
  return t === 4 || t === 5 ? TILE.GRANITE : t === 3 ? TILE.SAND : TILE.EARTH;
};

/**
 * The rules' tiles are the original's dig cells, which sit on the block corners, not on the blocks: a template's
 * tunnel (2 cells high) runs from the middle of one block row to the middle of the row two below (the start's side
 * tunnel: rows 40 and 42 half open, 41 whole), and the engine draws each block from which of its four corners are
 * open (marching squares, terrain.ts cornerBlocks). So tile (x, y) is the corner at block (x, y)'s top left, and its
 * 8 × 8 sub-cells are the four blocks' quarters around that corner. Open when at least half its sub-cells are (the
 * scripts' `get_hmap < 13`); then its floor is where the middle columns turn solid below an open sub-cell (8 when it
 * is open to the bottom). Rock at the top of a tile is a ceiling, not a floor. Its material is the original's: the first
 * terrain byte that says anything of its own block, the one south, east, south-east (below).
 *
 * Open or not is the rock's alone, whatever class the terrain byte gives it: the original's walk plane is derived from
 * the blocks' depth bytes only (EFFPASSWALK, docs/engine-re.md "Where a gnome can walk or climb"), and the templates'
 * own authored plane agrees. (Until 2026-12-02 a tile wholly in class-5 blocks was open whatever stood there, read as
 * the sky: it hollowed 449 tiles the templates' plane has floors on, the giant elf's bridges among them.)
 */
export function nodeGrid(bdb: Bdb, world: World): { open: Uint8Array; floor: Uint8Array; material: number[]; deep: Uint8Array; flat: Uint8Array } {
  const { w, h } = world;
  const open = new Uint8Array(w * h);
  const deep = new Uint8Array(w * h);
  const flat = new Uint8Array(w * h);
  const floor = new Uint8Array(w * h).fill(8);
  const mat: number[] = new Array(w * h);
  const sub = new Uint8Array(64);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Blocks round the corner of class 5 (open scenery): where all four are, the back wall is the backdrop, not rock
      // to call a cave's depth or a wall to climb.
      let scenery = 0;
      for (let q = 0; q < 4; q++) {
        const bx = Math.max(0, Math.min(w - 1, x - 1 + (q & 1)));
        const by = Math.max(0, Math.min(h - 1, y - 1 + (q >> 1)));
        const j = by * w + bx;
        const block = world.block[j];
        // Off the block table: air. A class-5 block keeps its own rock (the meadow's ground strip, a bridge's deck).
        const air = block >= bdb.count;
        if ((world.terrain[j] & 0x7f) === 5) scenery++;
        // This block's quarter nearest the corner: the right or left half, the bottom or top half.
        const c0 = q & 1 ? 0 : 4;
        const r0 = q >> 1 ? 0 : 4;
        for (let r = 0; r < 4; r++)
          for (let c = 0; c < 4; c++)
            sub[(r + (q >> 1) * 4) * 8 + c + (q & 1) * 4] = air ? 0 : bdb.aux[block * 89 + (r0 + r) * 8 + c0 + c];
      }
      const i = y * w + x;
      let n = 0;
      for (let k = 0; k < 64; k++) if (sub[k] < OPEN_BELOW) n++;
      // Its material: the first of four blocks' terrain bytes that says anything, its own block (x, y) first, then
      // the one south, east, south-east (the engine phase B writes the tile's +0x18 so; docs/engine-re.md "Where you
      // may dig" §1). Not a majority of the blocks round the corner: the riddle cave's earth plugs came out one tile
      // wide where the template paints two (2026-11-14 13:57: "you can dig a narrow shaft 3 tiles long").
      mat[i] = TILE.EARTH;
      for (const [dx, dy] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
        const v = world.terrain[Math.min(h - 1, y + dy) * w + Math.min(w - 1, x + dx)] & 0x7f;
        if (v) {
          mat[i] = material(v);
          break;
        }
      }
      // Open when half its sub-cells are.
      if (n < 32) continue;
      open[i] = 1;
      // A cave's depth: its open sub-cells' back wall mostly deep (fill under 6: z under 10; a tunnel's is 11).
      let deepCells = 0;
      for (let k = 0; k < 64; k++) if (sub[k] < 6) deepCells++;
      if (scenery < 4 && deepCells >= 24) deep[i] = 1;
      // A flat back wall close behind, at a dug tunnel's depth (10 to 12; the ladder's band holds on depth 10 or 11,
      // docs/engine-re.md "Ladder length"): a natural cave's piece of wall a gnome can climb, where its back wall
      // elsewhere lies deep and can't be held (2026-11-21: the treasure room's "visibly flat wall going all the
      // way down", "in general ... you are not allowed to hold on to the back of the cave").
      let flatCells = 0;
      for (let k = 0; k < 64; k++) if (sub[k] >= 10 && sub[k] <= 12) flatCells++;
      if (scenery < 4 && flatCells >= FLAT_CELLS) flat[i] = 1;
      const rock = (r: number) => sub[r * 8 + 3] >= OPEN_BELOW && sub[r * 8 + 4] >= OPEN_BELOW;
      for (let r = 1; r < 8; r++)
        if (rock(r) && !rock(r - 1)) {
          floor[i] = r;
          break;
        }
    }
  return { open, floor, material: mat, deep, flat };
}

/**
 * Not the original's (2026-11-10 18:32: "put one in the first cave just for the sake of having combat to test in
 * the vertical slice"): the original deletes every wuker of the start (Campaign.tcl :198) and grows them only later
 * with the random caves (urw_gng_001_c, urw_gng_043_b). Set false to play the start as the original.
 */
export const FIRST_CAVE_WUKER = true;

/**
 * A wuker standing on the floor of the first cave (urw_hol_*) right of the start (the owner 11-10 18:45: "the right cave"),
 * on a floor tile with room above and beside it (not on a wall), nearest the cave's middle.
 */
function firstCave(stamps: Stamp[]): Stamp | undefined {
  const start = stamps.find((t) => t.name === START.name) ?? START;
  const right = start.x + (start.w ?? 60);
  const caves = stamps.filter((t) => /^urw_hol_/.test(t.name));
  return caves.filter((t) => t.x >= right).sort((a, b) => a.x - b.x)[0] ?? caves[0];
}
function firstCaveWuker(stamps: Stamp[], world: { x0: number; y0: number; w: number; h: number }, open: ArrayLike<boolean | number>): LevelObject | null {
  const cave = firstCave(stamps);
  if (!cave) return null;
  const x0 = cave.x - world.x0;
  const y0 = cave.y - world.y0;
  const cx = x0 + (cave.w ?? 8) / 2;
  const cy = y0 + (cave.h ?? 8) / 2;
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (let y = Math.max(0, y0); y < Math.min(world.h - 1, y0 + (cave.h ?? 8)); y++)
    for (let x = Math.max(0, x0); x < Math.min(world.w, x0 + (cave.w ?? 8)); x++) {
      const i = y * world.w + x;
      // A floor: open with rock under it, open above and to both sides (a wall's foot or a ledge is no place).
      if (!open[i] || open[i + world.w] || !open[i - world.w] || !open[i - 2 * world.w] || !open[i - 1] || !open[i + 1]) continue;
      if (open[i - 1 + world.w] || open[i + 1 + world.w]) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d < bd) (bd = d), (best = [x, y]);
    }
  return best ? { cls: "Wuker", x: best[0] + 0.5, y: best[1] + 0.9, z: 0, rot: 0 } : null;
}

/** Classes the colony's start never has (Campaign.tcl deletes every Wuker after the templates are placed). */
const DROPPED = new Set(["Wuker"]);

/**
 * A template's objects (its `new` lines, templateObjects) stamped at (x, y) world tiles, with their editor info
 * (Editor_Set_Info: a mushroom's age, a monster's aggressivity range, a book's gains, a stand-in's gender) and owner,
 * in world tiles (the template's own coordinates plus its place).
 */
export function stampObjects(tcl: string, x: number, y: number): LevelObject[] {
  const objs = templateObjects(tcl, x, y);
  // An object's editor info follows its `new` (templateObjects keeps the file's order).
  const chunks = tcl.split(/\bnew\s+(?=\w+\s+")/).slice(1);
  const ok = chunks.length === objs.length;
  const infos = chunks.map((chunk) => /Editor_Set_Info\s*\{(.*)\}\s*$/m.exec(chunk)?.[1] ?? "");
  const owners = chunks.map((chunk) => Number(/set_owner\s+\$objhandle\s+(-?\d+)/.exec(chunk)?.[1] ?? 0));
  // `set_boxed $objhandle true|false` (the last one counts): a building lying in its box, or standing.
  const boxedOf = chunks.map((chunk) => [...chunk.matchAll(/set_boxed\s+\$objhandle\s+(\w+)/g)].pop()?.[1]);
  const info = (i: number, key: string) => {
    const v = ok ? new RegExp(`\\{${key}\\s+([-\\d.]+)\\}`).exec(infos[i])?.[1] : undefined;
    return v === undefined ? undefined : Number(v);
  };
  return objs.map((o, i) => {
    const age = o.cls === "Pilz" ? info(i, "age") : undefined;
    const content = o.cls.endsWith("brocken") ? info(i, "inhalt") : undefined;
    const lo = info(i, "aggr");
    const hi = info(i, "aggrmax");
    const owner = ok && owners[i] >= 1 ? owners[i] : 0;
    // A building of nobody's (`set_owner $objhandle -1`), not the start's own (owner 0): the world's.
    const world = ok && owners[i] === -1 && o.cls in BUILDINGS;
    const boxed = ok && (boxedOf[i] === "1" || boxedOf[i] === "true");
    // And one of the player's own standing (owner 0, not boxed): the colony's (state.ts standingBuilding).
    const mine = ok && owners[i] === 0 && !boxed && o.cls in BUILDINGS && !isLadder(o.cls) && !isLift(o.cls);
    const female = o.cls === "PseudoZwerg" && /\{gender\s+female\}/.test(infos[i] ?? "");
    const gains = o.cls === "Schatzbuch" && ok ? [...infos[i].matchAll(/\{(\w+)\s+([-\d.]+)\}/g)].map((m) => [m[1], Number(m[2])] as [string, number]) : [];
    const word = (key: string) => (ok ? new RegExp(`\\{${key}\\s+([\\w.]+)\\}`).exec(infos[i])?.[1] : undefined);
    const name = word("name");
    const target = word("target");
    // A switch's and a door's settings (switcher.tcl, doors.tcl Editor_Set_Info).
    const sd = ok && (o.cls.startsWith("Schalter_") || DOOR_INFO.test(o.cls)) ? switchDoorInfo(infos[i]) : {};
    const mode = sd.mode;
    const lower = o.cls === "Torwaechterin" && word("untereTW") === "1";
    const status = o.cls === "Zuschauer" ? word("status") : undefined;
    const mirror = o.cls === "Reflektor" && ok;
    const turn = mirror ? Object.fromEntries([...infos[i].matchAll(/\{([nsew])\s+([nsew])\}/g)].map((m) => [m[1], m[2]])) : undefined;
    const destroy = mirror ? word("destroy") : undefined;
    const first = mirror && word("firstreflektor") === "yes";
    // (Lava pours as water does: Lavawelt.tcl's Lava class, `{vpf 2} {volume 1500}`.)
    const wet = /^(Wasser|GulliSuper)/.test(o.cls) || o.cls === "Sulfur" || o.cls === "Lava";
    const vpf = wet ? info(i, "vpf") : undefined;
    const volume = wet ? info(i, "volume") : undefined;
    const height = wet ? info(i, "height") : undefined;
    const wtype = o.cls === "WasserTrans" ? word("type") : undefined;
    const occ = o.cls === "Troll" ? word("occupation") : undefined;
    const weapon = o.cls === "Troll" ? word("weapon") : undefined;
    const shield = o.cls === "Troll" ? word("shield") : undefined;
    const tscan = o.cls === "Troll" ? info(i, "scanrange") : undefined;
    const floor = o.cls === "Troll" ? info(i, "floor") : undefined;
    const ttex = o.cls === "Troll" ? info(i, "texture") : undefined;
    const tpl = o.cls === "Info_Lore_Waypoint" ? info(i, "template") : undefined;
    const sw = o.cls === "Spinne" ? { way: word("type"), fallon: word("fallon"), range: info(i, "baserange"), explore: info(i, "explorerange") } : undefined;
    const spider = sw && Object.values(sw).some((v) => v !== undefined) ? (Object.fromEntries(Object.entries(sw).filter(([, v]) => v !== undefined)) as LevelObject["spider"]) : undefined;
    const init = o.cls === "Spinne_tot" ? word("init") : undefined;
    // A guard's round: nested lists (`{walk {{50 2} {50 3}}}`, `{actions {{80 {sleep {20 25}}} {20 gaehnen}}}`).
    const guard = ok && (o.cls === "Troll" || o.cls.startsWith("Info_Pos_Troll")) ? Object.fromEntries((tclList(infos[i]) as unknown[]).filter((e): e is [string, unknown] => Array.isArray(e) && typeof e[0] === "string").map((e) => [e[0], e[1]])) : null;
    const flat = (v: unknown): (number | string)[] => (Array.isArray(v) ? v.flatMap(flat) : [/^-?[\d.]+$/.test(String(v)) ? Number(v) : String(v)]);
    const order = guard && Array.isArray(guard.walkorder) ? flat(guard.walkorder).map(Number) : undefined;
    const walk = guard && Array.isArray(guard.walk) ? (guard.walk as unknown[]).map((e) => flat(e).map(Number)).filter((e) => e.length === 2) as [number, number][] : undefined;
    const acts = guard && Array.isArray(guard.actions) ? ((guard.actions as unknown[]).map((e) => flat(e)).filter((e) => e.length >= 2 && typeof e[0] === "number") as [number, string, ...(number | string)[]][]) : undefined;
    const pos = o.cls.startsWith("Info_Pos_Troll");
    const nr = pos ? (info(i, "nr") || Number(o.cls.split("_")[3]) || 0) : undefined;
    const reach = pos ? info(i, "range") : undefined;
    const hp = info(i, "hitpoints");
    // obj_init's own values where the editor gave none (vorschau 2, sicht 1, repeat -1, 10 by 5, owner any).
    // (`koppeln`: the lifter of that name lights this one's box with its own, `inaktiv 1`: it looks only once the story
    // wakes it, Info_Fog_Aufdecker activate.)
    const link = o.cls === "Info_Fog_Aufdecker" ? word("koppeln") : undefined;
    const lift = o.cls === "Info_Fog_Aufdecker" ? { pre: info(i, "vorschau") ?? 2, xr: info(i, "xrange") ?? 10, yr: info(i, "yrange") ?? 5, sight: info(i, "sicht") ?? 1, repeat: info(i, "repeat") ?? -1, ...(info(i, "grau") !== undefined ? { grey: true as const } : {}), ...(info(i, "owner") !== undefined ? { owner: info(i, "owner") } : {}), ...(link ? { link } : {}), ...(info(i, "inaktiv") ? { asleep: true as const } : {}) } : undefined;
    const fdir = o.cls === "FlammenwerferK" ? word("dir") : undefined;
    const flame = o.cls === "FlammenwerferK" ? { dir: fdir === "left" ? ("left" as const) : ("right" as const), on: info(i, "activetime") ?? -1, off: info(i, "pausetime") ?? 0 } : undefined;
    const role = o.cls === "Info_Fenris" ? word("type") : undefined;
    const mama = o.cls === "Drache" && word("Drachenmama") === "true";
    const wp = o.cls === "Info_Riesenelfe_Waypoint" ? info(i, "wp") : undefined;
    const horizon = o.cls === "Info_Fog" ? { rgb: [info(i, "r") ?? 0.5, info(i, "g") ?? 0.5, info(i, "b") ?? 0.5] as [number, number, number], depth: info(i, "depth") ?? 5, size: info(i, "size") ?? 15 } : undefined;
    return { ...o, ...(wp !== undefined ? { wp } : {}), ...(horizon ? { horizon } : {}), ...(lift ? { lift } : {}), ...(order ? { order } : {}), ...(nr !== undefined ? { nr } : {}), ...(reach !== undefined ? { reach } : {}), ...(walk ? { walk } : {}), ...(acts ? { acts } : {}), ...(age ? { age } : {}), ...(content ? { content } : {}), ...(lo !== undefined || hi !== undefined ? { aggr: [lo ?? -2, hi ?? 2] as [number, number] } : {}), ...(owner ? { owner } : {}), ...(female ? { female } : {}), ...(gains.length ? { gains } : {}), ...(name ? { name } : {}), ...(target ? { target } : {}), ...(mode ? { mode } : {}), ...(sd.ops?.length ? { ops: sd.ops } : {}), ...(sd.fseq ? { fseq: sd.fseq } : {}), ...(sd.dry ? { dry: sd.dry } : {}), ...(sd.switchers?.length ? { switchers: sd.switchers } : {}), ...(sd.reachSw !== undefined ? { reachSw: sd.reachSw } : {}), ...(sd.countSw !== undefined ? { countSw: sd.countSw } : {}), ...(sd.swc ? { swc: sd.swc } : {}), ...(sd.startOpen ? { startOpen: sd.startOpen } : {}), ...(lower ? { lower } : {}), ...(status === "sit" || status === "stand" ? { status } : {}), ...(vpf !== undefined ? { vpf } : {}), ...(volume !== undefined ? { volume } : {}), ...(height !== undefined ? { height } : {}), ...(wtype ? { wtype } : {}), ...(occ ? { occ } : {}), ...(weapon ? { weapon } : {}), ...(shield ? { shield } : {}), ...(tscan !== undefined ? { scan: tscan } : {}), ...(floor !== undefined ? { floor } : {}), ...(ttex ? { skin: ttex - 1 } : {}), ...(boxed ? { boxed } : {}), ...(world ? { world } : {}), ...(mine ? { mine } : {}), ...(tpl ? { tpl } : {}), ...(hp !== undefined ? { hp } : {}), ...(turn ? { turn } : {}), ...(destroy ? { destroy } : {}), ...(first ? { first } : {}), ...(spider ? { spider } : {}), ...(init ? { init } : {}), ...(flame ? { flame } : {}), ...(role ? { role } : {}), ...(mama ? { mama: true as const } : {}) };
  });
}

/** Rows of earth kept under the deepest template of a growing level (it grows as they are dug into). */
export const GROW_MARGIN = 16;

/**
 * The jungle from the owner's files, put together from the seed; null when they aren't there. It is the whole map's
 * width (the original's 512), the stone bands painted, and grows downwards as caves are generated (growth.ts).
 */
export async function loadLevel(files: Files, seed = 1): Promise<Level | null> {
  const plan = await junglePlan(files);
  if (!plan) return null;
  const [start, ...first] = jungleLayout(plan, seed);
  const c = await composeLevel(files, [start, { ...PAINTING }, ...first], (st) => ({ x0: 0, y0: 0, w: MAP.w, h: Math.max(...st.map((t) => t.y + (t.h ?? 0))) + GROW_MARGIN }), seed);
  if (!c) return null;
  const level = levelOf(c);
  if (FIRST_CAVE_WUKER) {
    // The cave's own carnivorous plant, where its template has one, is the fight instead (2026-11-15: "maybe we
    // can have that instead of the hardcoded wuker"): it stays whatever the aggressivity (its template's range would
    // take it away at the start's), and no wuker comes.
    const stamps = c.parts.map((p) => p.st);
    const cave = firstCave(stamps);
    const x0 = (cave?.x ?? 0) - c.world.x0;
    const y0 = (cave?.y ?? 0) - c.world.y0;
    const plant = cave && level.objects.find((o) => o.cls === "Fresspflanze" && o.x >= x0 && o.x < x0 + (cave.w ?? 8) && o.y >= y0 && o.y < y0 + (cave.h ?? 8) + 1);
    if (plant) delete plant.aggr;
    else {
      const w = firstCaveWuker(stamps, c.world, nodeGrid(c.bdb, c.world).open);
      if (w) level.objects.push(w);
    }
  }
  return { ...level, stone: seed };
}

/** The level a composed world makes: its tiles, floors and deep caves, and the templates' objects in level tiles. */
export function levelOf(c: NonNullable<Awaited<ReturnType<typeof composeLevel>>>): Level {
  const { bdb, world } = c;
  const g = nodeGrid(bdb, world);
  let tiles = "";
  let floor = "";
  let deep = "";
  for (let i = 0; i < world.w * world.h; i++) {
    tiles += g.open[i] ? TILE.OPEN : g.material[i];
    floor += g.open[i] ? g.floor[i].toString(16) : "8";
    deep += g.deep[i] ? "1" : "0";
  }
  const objects: LevelObject[] = [];
  for (const { st, tcl } of c.parts)
    for (const o of stampObjects(tcl, st.x, st.y))
      // Into tiles: the corner grid is half a block left of and above the blocks.
      if (!DROPPED.has(o.cls)) objects.push({ ...o, x: o.x - world.x0 + 0.5, y: o.y - world.y0 + 0.5 });
  return { x0: world.x0, y0: world.y0, w: world.w, h: world.h, tiles, floor, deep, objects, source: "files", stamps: c.parts.map((p) => p.st) };
}

/**
 * The start screen's world (systeminit.tcl: `map create 64 64`, `call data/templates/unq_menue.tcl; MapTemplateSet 25
 * 28`, then the jungle's two end pieces `urw_gng_021_a` at 21 40 and `urw_gng_022_a` at 45 40): the cave the menu's
 * scenes play in (Scripts/sequences/Menue). Null without the owner's files.
 */
export const MENU_STAMPS: Stamp[] = [
  { name: "unq_menue", x: 25, y: 28 },
  { name: "urw_gng_021_a", x: 21, y: 40 },
  { name: "urw_gng_022_a", x: 45, y: 40 },
];
export async function menuLevel(files: Files): Promise<Level | null> {
  const c = await composeLevel(files, MENU_STAMPS, () => ({ x0: 0, y0: 0, w: 64, h: 64 }));
  return c ? levelOf(c) : null;
}

/**
 * The surface, where the Introduction plays (single_Tutorial.tcl calls oberwelt.tcl: `map create 500 200`, the
 * templates obw_tutorial at 32 0, obw_wettkampf at 160 0, obw_szene at 288 32): the paddock and the barracks of the
 * elf's lessons, the tournament's grounds, the scenes' stage. Null without the owner's files.
 */
export const INTRO_STAMPS: Stamp[] = [
  { name: "obw_tutorial", x: 32, y: 0 },
  { name: "obw_wettkampf", x: 160, y: 0 },
  { name: "obw_szene", x: 288, y: 32 },
];
export async function introLevel(files: Files): Promise<Level | null> {
  // (The map's 500 across; down to a margin under the lowest template, earth below it as the original's 200 rows.)
  const c = await composeLevel(files, INTRO_STAMPS, (st) => ({ x0: 0, y0: 0, w: 500, h: Math.max(...st.map((t) => t.y + (t.h ?? 0))) + MARGIN }));
  return c ? levelOf(c) : null;
}

/**
 * The map of Odin's two scenes before the lessons (single_Starttut.tcl calls startseqs.tcl: `map create 300 300`, the
 * templates unq_ende_b at 16 44 (Odin's hall: tourn_2170), unq_zwergenkoenig at 8 4 (the dwarf king's bedroom, on the
 * cave hol_015: odin_001) and unq_fenris_first at 32 152 (Fenris's cave, odin_001's middle), stamped in that order).
 * Null without the owner's files.
 */
export const PROLOGUE_STAMPS: Stamp[] = [
  { name: "unq_ende_b", x: 16, y: 44 },
  { name: "unq_zwergenkoenig", x: 8, y: 4 },
  { name: "unq_fenris_first", x: 32, y: 152 },
];
export async function prologueLevel(files: Files): Promise<Level | null> {
  // (300 across as the original's; down to a margin under the lowest template.)
  const c = await composeLevel(files, PROLOGUE_STAMPS, (st) => ({ x0: 0, y0: 0, w: 300, h: Math.max(...st.map((t) => t.y + (t.h ?? 0))) + MARGIN }));
  return c && c.parts.length === PROLOGUE_STAMPS.length ? levelOf(c) : null;
}

/**
 * A level of the same shape without the files: a granite-walled camp in a clearing at the top, earth below with a
 * dirt patch to dig through, mushrooms, stones, five gnomes. Deterministic from the seed.
 */
export function generatedLevel(seed: number, w = 48, h = 32): Level {
  let r = seed | 0 || 1;
  const rand = () => ((r = (Math.imul(r ^ (r >>> 15), 1 | r) + 0x6d2b79f5) | 0), ((r >>> 0) % 10007) / 10007);
  const t: number[] = Array(w * h).fill(TILE.EARTH);
  const floorRow = 10;
  const camp = { x0: 8, x1: w - 8 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (y <= floorRow && x >= camp.x0 && x < camp.x1) t[i] = TILE.OPEN;
      else if (y <= floorRow + 2 && x >= camp.x0 - 2 && x < camp.x1 + 2) t[i] = TILE.GRANITE;
      else if (y < floorRow && (x < camp.x0 - 2 || x >= camp.x1 + 2)) t[i] = TILE.GRANITE;
      else if (rand() < 0.08) t[i] = TILE.SAND;
    }
  // The way down: a strip of earth through the camp's granite floor.
  const dx = Math.floor(w / 2) + 6;
  for (let y = floorRow + 1; y <= floorRow + 2; y++) for (let x = dx; x < dx + 3; x++) t[y * w + x] = TILE.EARTH;
  // A cave below with more mushrooms.
  for (let y = floorRow + 9; y < floorRow + 12; y++) for (let x = 12; x < 30; x++) t[y * w + x] = TILE.OPEN;
  const objects: LevelObject[] = [];
  const fy = floorRow + 1;
  for (let k = 0; k < 5; k++) objects.push({ cls: "Zwerg", x: camp.x0 + 6 + k * 1.2, y: fy, z: 12.5, rot: 4.71 });
  for (const [x, age] of [[camp.x0 + 14, 3], [camp.x0 + 16, 2], [camp.x0 + 18, 1]]) objects.push({ cls: "Pilz", x, y: fy, z: 9, rot: 0, age });
  for (let k = 0; k < 4; k++) objects.push({ cls: "Grillpilz", x: camp.x0 + 3 + k * 0.4, y: fy, z: 12, rot: 0 });
  for (let k = 0; k < 3; k++) objects.push({ cls: "Pilzstamm", x: camp.x0 + 10 + k * 0.5, y: fy, z: 12, rot: 0 });
  for (let k = 0; k < 3; k++) objects.push({ cls: "Stein", x: camp.x0 + 20 + k * 0.5, y: fy, z: 12, rot: 0 });
  for (const x of [16, 20, 25]) objects.push({ cls: "Pilz", x, y: floorRow + 12, z: 9, rot: 0, age: 3 });
  return { x0: 0, y0: 0, w, h, tiles: t.join(""), floor: "8".repeat(w * h), objects, source: "generated" };
}
