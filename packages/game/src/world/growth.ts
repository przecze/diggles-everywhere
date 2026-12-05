// The jungle grows as you dig, as the original's: CStoryMgr (the story map, the dig latch, the free rect and the story
// caves) and CLevelGenerator (the lg_* grower), driven by story.tcl's idle state, `generate_next` and `load_next`.
// The laws and numbers are the engine's (the decompile, cited by function and line; Diggles-Unity's
// Docs/WORLDGEN_ORIGINAL_RE.md reads it the same way), the code our own: the grower is world/grower.ts. The pieces come
// from the original's templates (re/tools/world_catalog.ts → game-assets/world/urwald.json).
//
// The chain: a dig of a planned tunnel toward rock nobody grew yet adds pressure (DigNotify: +2 sideways, +4 down, +1
// up); past 32 it latches a breakthrough one cell ahead. Every 0.5 s the StoryMgr streams one waiting piece into the
// world (load_next) or, with none waiting, takes the latch (sm_scan) and generates: the free rect of un-grown cells
// around it (sm_get_level_info), maybe one of the story's own caves (by depth and dice, if it fits), a start piece one
// cell past the breakthrough facing on (lg_set_starttemplatepro), and a cluster grown from it door to door until every
// door is mated or capped (lg_start); a cluster that can't close fails whole, and the next dig there tries again.
// Pure: no files, no DOM. Coordinates are world tiles (the original's 512 × 640 map); the story map's cells are 4 × 4.
import { Grower, type Job, type Piece } from "./grower.ts";
import type { LevelObject } from "./level.ts";

// ---- the catalog (static, from the files) ------------------------------------------------------------------------

/** A template the grower knows: its size, doors, objects of the filter classes, what it stamps. */
export interface CatPiece {
  n: string;
  /** Its group in the jungle's pool (Urwald.Std.Gng / Gsg / Hol); absent: not in the pool (a story cave's piece). */
  g?: "Gng" | "Gsg" | "Hol";
  w: number;
  h: number;
  /** Doors: [x, y, side] on its border, side 0 left, 1 top, 2 right, 3 bottom (the engine). */
  d: [number, number, number][];
  /** Objects of the filter classes it brings (def+0x34). */
  oc?: Record<string, number>;
  /** -gamecount, -levelcount, -tunnel (lginit.tcl LG_set_templateprops; Hol and Gsg: levelcount 1). */
  gc?: number;
  lc?: number;
  tu?: number;
  /** What it stamps per tile, run-length coded (unpackTiles). */
  t: string;
  /** The objects the rules keep: [class, x, y, z, rot, extra?] at its own coordinates. */
  o: (string | number | Record<string, unknown>)[][];
  /**
   * Its things that keep a building out, the same way ([class, x, y, z, rot]): the scenery whose model has a collision
   * map and the invisible collision boxes Info_Coll_a .. _r (re/tools/collide.ts's classes). The view draws a piece's
   * scenery from the template itself; the rules need only these (state.ts addScenery).
   */
  sc?: (string | number)[][];
  /**
   * A small tunnel piece's shape for the dressing of dug tunnels (jungle/dress.ts): per block, row by row, "1" where
   * it is tunnel floor; and how many things its script makes. Only on whole pieces of at most 16 blocks.
   */
  sh?: string;
  nd?: number;
  /** Its open tiles (y × w + x) with a flat back wall at a tunnel's depth, which a gnome can climb (catalog v 2). */
  fl?: number[];
}

/** One of the story's caves (CampaignInit.tcl `sm_add_temp`: its depth band and options). */
export interface CatTemp {
  name: string;
  lo: number;
  hi: number;
  exclusive?: boolean;
  zoneborder?: string;
  stoneidx?: number;
  mindist?: [string, number];
  middist?: number;
  nonrelevant?: number;
  digconnect?: [number, number];
  connect?: string;
  checkalign?: number;
}

export interface Catalog {
  v: number;
  /** lg_addfilterclass: the classes whose objects pieces are counted by. */
  filter: string[];
  pieces: CatPiece[];
  temps: CatTemp[];
  /** sm_def_temp_group: a story cave made of pieces ([name, dx, dy]) and its courtyards ([x0, y0, x1, y1, type]). */
  groups: Record<string, { subs: [string, number, number][]; mat: [number, number, number, number, number][] }>;
  /**
   * The zones under the first (CampaignInit.tcl sm_add_zone, in order: Metall, Kristall, Lava), each with its own
   * story caves; their pieces are among `pieces` (told apart by the files' prefix), their composites in `groups`.
   */
  zones?: CatZone[];
  /**
   * The steam cart's rails in the world under the gate (classes/story/lorenbahn_waypoints.txt): each stretch
   * "<from>_<to>" as [the piece 1..4 it is measured from (swf_unq_lore_00N's Info_Lore_Waypoint), then its points
   * [x, y, z, roty, rotz, min speed+, max speed+]].
   */
  lore?: Record<string, [number, ...number[][]]>;
  /**
   * The end's pieces (zone Ende: unq_ende, the giant elf's castle on the surface; unq_ende_seq, Valhalla; unq_menue, the
   * menu's corner under it; unq_tod, the place of death once the colony is gone), stamped over a wiped map
   * (jungle/finale.ts), never grown from.
   */
  end?: CatPiece[];
}

/** A zone of the map under the jungle (story.tcl generate_next: `$zone.Std`, its cave pieces' value, its wanted things). */
export interface CatZone {
  name: string;
  /** Its files' prefix: "swf_" for Metall. */
  pre: string;
  temps: CatTemp[];
}

/** lg_set_templategroupvalue $zone.Std.Hol (story.tcl :141-146) and the zones' object counts (story.tcl :965-987). */
const ZONES: Record<string, { hol: number; oc: Record<string, number> }> = {
  Urwald: { hol: 0.287, oc: { Kohle: 0, Kristallerz: 0, Golderz: 0, Eisenerz: 0, Pilz: 12 } },
  Metall: { hol: 0.185, oc: { Kohle: 5, Kristallerz: 0, Golderz: 2, Eisenerz: 15, Pilz: 5 } },
  Kristall: { hol: 0.077, oc: { Kohle: 15, Kristallerz: 20, Golderz: 5, Eisenerz: 20, Pilz: 5 } },
  Lava: { hol: 0.105, oc: { Kohle: 20, Kristallerz: 20, Golderz: 15, Eisenerz: 20, Pilz: 3 } },
};

/**
 * The jungle's catalog with the next zone's under it (re/tools/world_catalog.ts DATA Metall): one list of pieces (a
 * piece both have is the zone's own: swf_gng_022_c stands at the gate and is a pool piece below), the composites
 * together, the zone's story caves by themselves. The cave that leads on to a zone the catalog hasn't is left out,
 * so the world ends in rock there and not in a gate to nothing.
 */
export function withZone(cat: Catalog, name: string, pre: string, zone: Catalog): Catalog {
  const own = new Set(zone.pieces.map((p) => p.n));
  // (Its own way on, the cave at its border, is placed too: the sulphur bridge of swf_uebergang_kris.)
  const temps = zone.temps;
  return { ...cat, pieces: [...cat.pieces.filter((p) => !own.has(p.n)), ...zone.pieces], groups: { ...zone.groups, ...cat.groups }, zones: [...(cat.zones ?? []), { name, pre, temps }], ...(zone.lore ? { lore: zone.lore } : {}) };
}

type Group = Catalog["groups"][string];
const normed = new WeakMap<Group, Group>();
/**
 * A composite as the engine keeps it (sm_def_temp_group's finaliser the engine, docs/engine-re.md "Template groups
 * are normalised"): with the least x and the least y over its pieces and courtyards both above 0, both are taken off
 * every offset, so its box starts at (0, 0); with either at 0 or less nothing is taken off. (The files' offsets are
 * where the cave lay in its author's map: the sunken ship's start at 148, 224.)
 */
function groupOf(cat: Catalog, name: string): Group | undefined {
  const raw = cat.groups[name];
  if (!raw) return undefined;
  let g = normed.get(raw);
  if (!g) {
    const x = Math.min(...raw.subs.map((t) => t[1]), ...raw.mat.flatMap((m) => [m[0], m[2]]));
    const y = Math.min(...raw.subs.map((t) => t[2]), ...raw.mat.flatMap((m) => [m[1], m[3]]));
    g = x > 0 && y > 0 ? { subs: raw.subs.map(([n, dx, dy]) => [n, dx - x, dy - y]), mat: raw.mat.map(([x0, y0, x1, y1, t]) => [x0 - x, y0 - y, x1 - x, y1 - y, t]) } : raw;
    // A piece of a world not at hand yet (the way on to the crystal world: swf_uebergang_kris ends with kris_unq_start)
    // is left out, so the rest of the cave is placed; the offsets are the whole composite's.
    if (g.subs.some(([n]) => !cat.pieces.some((q) => q.n === n))) g = { subs: g.subs.filter(([n]) => cat.pieces.some((q) => q.n === n)), mat: g.mat };
    normed.set(raw, g);
  }
  return g;
}

/** What a stamp writes into a tile: the rules' tile (0 open, 1 earth, 2 sand, 3 granite), its floor, deep, or skip. */
export interface StampTile {
  tile: number;
  floor: number;
  deep: boolean;
}

/** A piece's tiles, unpacked (null: left as it is: native transparency, the engine). */
export function unpackTiles(t: string): (StampTile | null)[] {
  const out: (StampTile | null)[] = [];
  for (let i = 0; i < t.length; ) {
    const c = t[i++];
    let n = 0;
    while (i < t.length && t[i] >= "0" && t[i] <= "9") n = n * 10 + Number(t[i++]);
    const v: StampTile | null =
      c === "." ? null : c === "E" ? { tile: 1, floor: 8, deep: false } : c === "S" ? { tile: 2, floor: 8, deep: false } : c === "G" ? { tile: 3, floor: 8, deep: false } : { tile: 0, floor: (c.charCodeAt(0) - 97) % 9, deep: c.charCodeAt(0) - 97 >= 9 };
    for (let k = 0; k < Math.max(1, n); k++) out.push(v);
  }
  return out;
}

/** A piece's objects as the level's (world tiles: its place plus its own coordinates). */
export function pieceObjects(p: CatPiece, x: number, y: number): LevelObject[] {
  return p.o.map(([cls, ox, oy, z, rot, extra]) => ({ cls: cls as string, x: x + (ox as number), y: y + (oy as number), z: z as number, rot: rot as number, ...((extra as object | undefined) ?? {}) }));
}

/** A piece's things that keep a building out (`sc`), as the level's objects (world tiles). */
export function pieceScenery(p: CatPiece, x: number, y: number): LevelObject[] {
  return (p.sc ?? []).map(([cls, ox, oy, z, rot]) => ({ cls: cls as string, x: x + (ox as number), y: y + (oy as number), z: z as number, rot: rot as number }));
}

// ---- the growth's own state (saved with the game) ---------------------------------------------------------------

/** The original's map (Campaign.tcl `map create 512 640`) and its story map (`sm_create_map`: 4 × 4 tiles a cell). */
export const MAP = { w: 512, h: 640, res: 4 } as const;
const CW = MAP.w / MAP.res;
const CH = MAP.h / MAP.res;

export interface Growth {
  /** The story map, one character per cell (CW × CH, row by row): "1" grown (no new cave there), "0" not. */
  map: string;
  /** Dig pressure (+0x98) and the threshold (+0x9c, sm_set_digcount 32). */
  weight: number;
  digcount: number;
  /** The latest breakthrough (+0x88..+0x94): dig side (1 up, 2 down, 4 left, 8 right) and the tile ahead. */
  latch: { dir: number; x: number; y: number; consumed: boolean } | null;
  failcount: number;
  /**
   * The map's offset down (`map getoffset`'s y, tiles, a multiple of 4): the story map is a window of MAP.h rows that
   * story.tcl moves down when the clan leaves a world (check_uebergang: `map move 0 4` until the crossing's marker
   * lies 32 rows under the window's top), so every world has nearly the whole map under its gate. `map` holds the
   * window's rows.
   */
  off?: number;
  /** The rows `sm_draw_stone -exlimit` has laid stone over (world tiles, from and to), one per barrier placed. */
  bands?: [number, number][];
  gencount: number;
  /** Story caves placed (+0x14 used), and the pieces of a composite seen so far. */
  used: string[];
  seen: Record<string, string[]>;
  /** Object-bearing pieces emitted this game (+0x50): such a piece ships once (the engine). */
  emitted: Record<string, number>;
  /** temp_buffer: pieces waiting to be stamped, nearest the breakthrough first. */
  buffer: [string, number, number][];
  /** Every stamped template's rect (tile+0x13 HasTpl): no forced piece over one (the engine). */
  tpl: [number, number, number, number][];
  /** sm_set_temp's placements (sm_get_temppos). */
  placed: [string, number, number][];
  /** The jungle's lower bound (sm_set_zone 0 when the metal gate is placed): no jungle growth below. */
  zoneBottom: number;
  /** The bounds under it, in the zones' order (sm_set_zone 1 at the sulphur bridge, 2 at the lava world's start). */
  bounds?: number[];
  /** StartCnt: the StoryMgr waits 5 s before it first looks (story.tcl idle). */
  start: number;
  /** `sm_force_zone`: every row is of this zone (a sandbox's world, world/sandbox.ts: 1 Metall, 2 Kristall, 3 Lava). */
  force?: number;
}

export function newGrowth(): Growth {
  return { map: "0".repeat(CW * CH), weight: 0, digcount: 32, latch: null, failcount: 0, gencount: 0, used: [], seen: {}, emitted: {}, buffer: [], tpl: [], placed: [], zoneBottom: -1, start: 10 };
}

const cellOf = (v: number) => (v + ((v >> 31) & 3)) >> 2;

/** The engine: a cell's mark, off the map grown. */
export function grown(g: Growth, cx: number, cy: number): boolean {
  cy -= (g.off ?? 0) >> 2;
  return cx < 0 || cy < 0 || cx >= CW || cy >= CH || g.map.charCodeAt(cy * CW + cx) === 49;
}

/** The engine: a rect of cells marked grown; one partly off the map marks nothing. */
export function markCells(g: Growth, cx: number, cy: number, cw: number, ch: number) {
  cy -= (g.off ?? 0) >> 2;
  if (cx < 0 || cy < 0 || cx + cw > CW || cy + ch > CH || cw <= 0 || ch <= 0) return;
  const m = g.map.split("");
  for (let y = cy; y < cy + ch; y++) for (let x = cx; x < cx + cw; x++) m[y * CW + x] = "1";
  g.map = m.join("");
}

/**
 * `map move 0 4`, `rows / 4` times (story.tcl's idle state after check_uebergang set Reloc_count): the window goes
 * down by whole cells, the rows over it are gone from the story map, the new ones under it are ungrown but for the
 * side bands' cells (stoneBands: the map's left and right 32 columns stay stone all the way down).
 */
export function moveMap(g: Growth, rows: number) {
  const cells = Math.trunc(rows / MAP.res);
  if (cells <= 0) return;
  g.off = (g.off ?? 0) + cells * MAP.res;
  const side = "1".repeat(8);
  const fresh = side + "0".repeat(CW - 16) + side;
  g.map = cells >= CH ? fresh.repeat(CH) : g.map.slice(cells * CW) + fresh.repeat(cells);
}

/** sm_mark_temparea / lg_get_level's marking: a template's rect (tiles) as cells, rounded up. */
export function markTiles(g: Growth, x: number, y: number, w: number, h: number) {
  markCells(g, cellOf(x), cellOf(y), (w >> 2) + (w & 3 ? 1 : 0), (h >> 2) + (h & 3 ? 1 : 0));
}

/** A stamp recorded: its rect is templated (HasTpl) and its cells grown (sm_mark_temparea, lg_get_level :276). */
export function recordStamp(g: Growth, x: number, y: number, w: number, h: number) {
  g.tpl.push([x, y, w, h]);
  markTiles(g, x, y, w, h);
}

// ---- the stone bands (sm_draw_stone, the engine → the engine) ----------------------------------------------

/**
 * The original's undiggable stone where the world ends (Campaign.tcl `sm_draw_stone -border`, `-funnel`): bands of
 * stone over the top 32 rows and the left and right 32 columns, and the start's funnel, two stone wedges from the sides
 * that narrow downwards (rows 16.. in steps of 4, 236 tiles wide less 8 a step), each thinning out toward its inner
 * edge by the painter's falloff (the engine: p = 1 − ((mid − x)/w)² · w / strength'). Each tile's chance is drawn
 * from its own place (a hash of the seed and the tile: the original draws its shared stream in order). The bands'
 * cells are grown (no cave is generated into them).
 */
export function stoneBands(H: number = MAP.h, funnel = true): { x0: number; y0: number; x1: number; y1: number; flags: number; strength: number }[] {
  const W = MAP.w;
  const out = [
    { x0: 0, y0: 0, x1: W, y1: 32, flags: 1, strength: 2.5 },
    { x0: 0, y0: 0, x1: 32, y1: H + 4, flags: 4, strength: 1 },
    { x0: W - 32, y0: 0, x1: W, y1: H + 4, flags: 8, strength: 1 },
  ];
  // (A sandbox's level has the border alone: SandboxUrw.tcl's `-funnel` line is commented out.)
  if (funnel) for (let y = 16, bw = CW * 2 - 20; bw > 0; y += 4, bw -= 8) out.push({ x0: W - bw, y0: y, x1: W, y1: y + 6, flags: 8, strength: 1 }, { x0: 0, y0: y, x1: bw, y1: y + 6, flags: 4, strength: 1 });
  return out;
}

/** A tile's chance in a band (the engine); 0 outside it (its last row and column are left out, :56/:62). */
function bandChance(b: ReturnType<typeof stoneBands>[number], x: number, y: number, H: number = MAP.h): number {
  const x0 = Math.max(0, b.x0);
  const y0 = Math.max(0, b.y0);
  const x1 = Math.min(MAP.w, b.x1);
  const y1 = Math.min(H, b.y1);
  if (x < x0 || y < y0 || x >= x1 - 1 || y >= y1 - 1) return 0;
  const w = x1 - x0;
  const h = y1 - y0;
  const sp = b.strength / (Math.min(w, h) * 0.2);
  const mx = Math.trunc(w / 2) + x0;
  const my = Math.trunc(h / 2) + y0;
  let p = 1;
  if (b.flags & 4 && mx < x) p -= (((mx - x) / w) * (mx - x)) / w / sp;
  if (b.flags & 8 && x < mx) p -= (((mx - x) / w) * (mx - x)) / w / sp;
  if (b.flags & 1 && my < y) p -= (((my - y) / h) * (my - y)) / h / sp;
  if (b.flags & 2 && y < my) p -= (((my - y) / h) * (my - y)) / h / sp;
  return p;
}

/** A number in [0, 1) for a tile and a draw (the seed's own). */
function hash01(seed: number, x: number, y: number, k: number): number {
  let h = (seed ^ Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 7, 0x85ebca77) ^ Math.imul(k + 13, 0xc2b2ae3d)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Whether the bands made this tile stone (each band that covers it draws once: the overlaps make it likelier). */
export function stoneAt(seed: number, x: number, y: number, bands = stoneBands(), H: number = MAP.h): boolean {
  for (let k = 0; k < bands.length; k++) {
    const p = bandChance(bands[k], x, y, H);
    if (p > 0 && hash01(seed, x, y, k) * 32768 <= p * 32768) return true;
  }
  return false;
}

/**
 * Whether `-exlimit`'s band over these rows made this tile stone: the painter over the map's whole width, thinning out
 * toward the band's first and last rows (flags 3, strength 2.0).
 */
export function limitStone(seed: number, x: number, y: number, y0: number, y1: number): boolean {
  const p = bandChance({ x0: 0, y0, x1: MAP.w, y1, flags: 3, strength: 2 }, x, y, 1e9);
  return p > 0 && hash01(seed, x, y, 97) <= p;
}

/** The bands' cells grown (the engine), and -border's top 9 rows of cells (:943: no growth at the surface). */
export function markBands(g: Growth, funnel = true) {
  for (const b of stoneBands(MAP.h, funnel)) {
    const x0 = Math.max(0, b.x0);
    const y0 = Math.max(0, b.y0);
    const x1 = Math.min(MAP.w, b.x1);
    const y1 = Math.min(MAP.h, b.y1);
    markCells(g, x0 >> 2, y0 >> 2, (x1 - x0) >> 2, (y1 - y0) >> 2);
  }
  markCells(g, 0, 0, CW, 9);
}

// ---- DigNotify (the engine) and sm_scan (the engine) ---------------------------------------------------------

/**
 * A tile dug, before it opens: `tunnel(x, y)` tells whether a tile is marked as a planned tunnel (the mode-1 dig
 * mark; a cave's marks and unmarked rock don't count, the engine). Clears the latch, marks the dug cell
 * grown, then the first of the four tiles 4 ahead (+x, +y, −x, −y) that is un-grown and planned too adds its weight;
 * past the threshold it latches there. At most one bump a dig.
 */
export function digNotify(g: Growth, x: number, y: number, tunnel: (x: number, y: number) => boolean) {
  if (x < 8 || y < 8 + (g.off ?? 0) || x >= MAP.w - 8 || y >= MAP.h + (g.off ?? 0) - 8) return;
  g.latch = null;
  if (!grown(g, cellOf(x), cellOf(y))) markCells(g, cellOf(x), cellOf(y), 1, 1);
  if (!tunnel(x, y)) return;
  for (const [nx, ny, dir, weight] of [[x + 4, y, 8, 2], [x, y + 4, 2, 4], [x - 4, y, 4, 2], [x, y - 4, 1, 1]] as const) {
    if (grown(g, cellOf(nx), cellOf(ny)) || !tunnel(nx, ny)) continue;
    g.weight += weight;
    if (g.weight > g.digcount) g.latch = { dir, x: nx, y: ny, consumed: false };
    return;
  }
}

/** sm_scan: the latched breakthrough's cell, once (the weight stays: a failed generation is retried by the next dig). */
export function scan(g: Growth): [number, number] | null {
  const l = g.latch;
  if (!l || !l.dir || !l.x || !l.y || l.consumed) return null;
  l.consumed = true;
  return [cellOf(l.x), cellOf(l.y)];
}

// ---- generate_next (story.tcl :125-289) --------------------------------------------------------------------------

/**
 * What the world tells the generator: random numbers (the rules' stream), how many of a class the player sees, and
 * whether a tile is a planned tunnel (the dig mark the start's walk needs, the engine).
 */
export interface World {
  rand: () => number;
  /** obj_count: objects of these classes the player sees (define_obj_counts). */
  count: (classes: string[]) => number;
  tunnel: (x: number, y: number) => boolean;
  /** Where the siren stands (world tiles across; obj_query -class Lorelei: her crystal stays when broken), if anywhere. */
  siren?: () => number | undefined;
}


/** A generation: the pieces it placed (world tiles), or why not. */
export interface Generated {
  pieces: [string, number, number][];
  utemp: string;
  why: string;
  /** An `-exclusive` story cave placed: the rows (world tiles, from and to) `sm_draw_stone -exlimit` lays stone over. */
  band?: [number, number];
}

/** The engine: the candidates heaviest first, by the engine's quicksort (the middle as pivot, parked at the end). */
function sortByWeight(a: [CatTemp, number][], lo: number, hi: number) {
  const swap = (i: number, j: number) => ([a[i], a[j]] = [a[j], a[i]]);
  if (lo >= hi) return;
  while (lo !== hi - 1) {
    swap((lo + hi) >> 1, hi);
    const pv = a[hi][1];
    let i = lo;
    let j = hi;
    for (;;) {
      while (pv <= a[i][1] && i < j) i++;
      let met = false;
      while (a[j][1] <= pv) {
        if (j <= i) {
          met = true;
          break;
        }
        j--;
      }
      if (met || j <= i) break;
      swap(i, j);
    }
    swap(hi, j);
    sortByWeight(a, lo, i - 1);
    lo = j + 1;
    if (hi <= lo) return;
  }
  if (a[lo][1] < a[hi][1]) swap(lo, hi);
}

/**
 * The barriers of story caves placed before the stone was laid for them (a game from before 2026-11-22): each
 * `-exclusive` cave's stone piece among the stamps without its band yet, as rows from and to.
 */
export function missingBands(cat: Catalog, g: Growth, stamps: { name: string; y: number; h?: number }[]): [number, number][] {
  const out: [number, number][] = [];
  for (const t of [...cat.temps, ...(cat.zones ?? []).flatMap((z) => z.temps)]) {
    if (!t.exclusive) continue;
    const sub = t.stoneidx !== undefined ? groupOf(cat, t.name)?.subs[t.stoneidx]?.[0] : undefined;
    const st = stamps.find((x) => x.name === (sub ?? t.name));
    if (!st?.h || g.bands?.some((b) => b[0] === st.y)) continue;
    (g.bands ??= []).push([st.y, st.y + st.h]);
    markCells(g, 0, st.y >> 2, CW, st.h >> 2);
    out.push([st.y, st.y + st.h]);
  }
  return out;
}

/**
 * sm_get_zone: the zone a row lies in (0 the jungle, 1 the world under its gate, ...) and the row that zone begins at
 * (its story caves' depths count from there). A zone ends where the story set its bound: at the metal gate, the
 * sulphur bridge, the lava world's start (story.tcl generate_next: sm_set_zone 0, 1, 2 with the piece's row + 8). A
 * forced zone (`sm_force_zone`, a sandbox's) is every row's.
 */
export function zoneAt(g: Growth, row: number): [number, number] {
  if (g.force) return [g.force, 0];
  let zi = 0;
  let base = 0;
  for (const b of [g.zoneBottom, ...(g.bounds ?? [])]) {
    if (b < 0 || row <= b) break;
    zi++;
    base = b;
  }
  return [zi, base];
}

/** generate_next {x y}: one generation at a scan cell; the placements go to the buffer (nearest first). */
export function generateNext(cat: Catalog, g: Growth, w: World, cx: number, cy: number): Generated {
  const out: Generated = { pieces: [], utemp: "", why: "" };
  // The zone there (sm_get_zone: under the jungle's bound the next world's caves grow, from its own pieces and with
  // its own story caves, their depths counted from the bound: the engine's zoneBase).
  const [zi, base] = zoneAt(g, cy * MAP.res);
  const under = zi > 0;
  const zone = under ? cat.zones?.[zi - 1] : undefined;
  if (under && !zone) return (out.why = zi > 1 ? `below the world of ${cat.zones?.[zi - 2]?.name}` : "below the jungle"), out;
  const tune = ZONES[zone?.name ?? "Urwald"] ?? ZONES.Urwald;
  if (zone) cat = { ...cat, temps: zone.temps };
  const sort: [number, number] = [cx * MAP.res, cy * MAP.res];
  const dice = new Dice(w, g, MAP);
  const grower = newGrower(cat, g, dice, { pre: zone?.pre ?? "urw_", hol: tune.hol });
  const frame = frameAt(cat, g, dice, grower, cx, cy, zone ? base : 0);
  const info = frame.rect;
  if (info.w * MAP.res < 16 || info.h * MAP.res < 16) return markCells(g, cx, cy, 1, 1), (out.why = `too small: ${info.w}x${info.h} cells at ${info.x},${info.y}`), out;
  const plan = startJob(cat, g, w, dice, grower, frame);
  if (!plan) return markCells(g, cx, cy, 1, 1), (out.why = "no dig mark"), out;
  if (plan.rect.w * MAP.res < 16 || plan.rect.h * MAP.res < 16) return markCells(g, cx, cy, 1, 1), (out.why = "too small"), out;
  // A story cave: the ring pieces out of the pool (lg_tp_setfilter " $zone.Std.Gsg ", the engine removes them).
  if (plan.cave) grower.pool = grower.pool.filter((p) => p.g !== "Gsg");
  // define_obj_counts: a deficit of a wanted class steers the cost toward pieces bringing it (lg_set_objcount c 0 n 32).
  for (const [cls, want] of Object.entries(tune.oc)) {
    const have = cls === "Pilz" ? w.count(["Pilz"]) + Math.trunc(w.count(["Pilzhut", "Pilzstamm"]) / 3) : w.count([cls]);
    if (want - have > 0) grower.wants.set(cls, { min: 0, max: want - have, stride: 32 });
  }
  const level = grower.grow(plan.job);
  out.utemp = plan.cave;
  if (!level.length) {
    // A failed generation marks nothing and keeps the weight: the next dig there latches again (story.tcl :210-221).
    if (g.failcount >= 4) g.failcount = 0;
    g.failcount++;
    out.why = grower.fail || "nothing placed";
    return out;
  }
  // lg_get_level (the engine): every placement's cells grown, the pressure gone, object pieces counted as emitted.
  for (const [n, x, y] of level) {
    const p = grower.piece(n)!;
    markTiles(g, x, y, p.w, p.h);
    if (p.oc) g.emitted[n] = (g.emitted[n] ?? 0) + 1;
  }
  g.weight = 0;
  g.failcount = 0;
  g.gencount++;
  setTemps(cat, g, level);
  const forced: [string, number, number][] = [];
  for (const [n, x, y] of level) {
    // The story's hooks (story.tcl :240-266): the metal gate ends the jungle; the two troll caves are one choice.
    if (n === "urw_unq_metalltor") g.zoneBottom = y + 8;
    else if (n === "swf_unq_bruecke") (g.bounds ??= [])[0] = y + 8;
    else if (n === "lava_unq_start") ((g.bounds ??= [])[0] ??= -1), (g.bounds[1] = y + 8);
    else if (n === "urw_unq_troll_012_a") setTemps(cat, g, [["urw_unq_troll_014_a", x, y]]);
    else if (n === "urw_unq_troll_014_a") setTemps(cat, g, [["urw_unq_troll_012_a", x, y]]);
    // The lava world's fourth ring found: Fenris's own cave goes to the top of the map's window, on the side away from
    // the siren (`fill_temp_buffer {lava_unq_fenris.tcl X 8+offset}`: x 380 when the Lorelei stands left of 275, else
    // 12). Ours marks it used too, so the registry, where it is also listed, never places a second (the original's
    // sm_set_temp isn't called for it).
    else if (n === "lava_unq_4thring" && !g.used.includes("lava_unq_fenris") && cat.pieces.some((p) => p.n === "lava_unq_fenris")) {
      const sx = w.siren?.();
      forced.push(["lava_unq_fenris", sx !== undefined && sx < 275 ? 380 : 12, 8 + (g.off ?? 0)]);
    }
    // Fenris's hidden halls, where his interludes play (jungle/interludes.ts): at the map's left edge, under the
    // window's top by the offset of the moment. Each once where it goes (it is in no registry).
    for (const [h, hx, hy] of HALLS[n] ?? [])
      if (cat.pieces.some((p) => p.n === h) && ![...g.placed, ...forced].some(([q, qx]) => q === h && qx === hx)) forced.push([h, hx, hy + (g.off ?? 0)]);
  }
  if (forced.length) setTemps(cat, g, forced);
  // sm_draw_stone -exlimit (the engine, story.tcl generate_next, before the pieces are stamped): an `-exclusive`
  // cave just placed gets stone over the rows of its `-stoneidx` piece (else its own), from one side of the map to the
  // other, so the gate, the dragon or the bridge is the only way on; the band's cells are grown.
  const ex = plan.cave ? cat.temps.find((t) => t.name === plan.cave && t.exclusive) : undefined;
  if (ex) {
    const sub = ex.stoneidx !== undefined ? groupOf(cat, ex.name)?.subs[ex.stoneidx]?.[0] : undefined;
    const own = new Set(sub ? [sub] : (groupOf(cat, ex.name)?.subs.map((x) => x[0]) ?? [ex.name]));
    const at = level.filter(([n]) => own.has(n));
    if (at.length) {
      const y0 = Math.min(...at.map(([, , y]) => y));
      const y1 = Math.max(...at.map(([n, , y]) => y + grower.piece(n)!.h));
      out.band = [y0, y1];
      (g.bands ??= []).push([y0, y1]);
      markCells(g, 0, y0 >> 2, CW, (y1 - y0) >> 2);
    }
  }
  // fill_temp_buffer + lg_sort_level: nearest the breakthrough first; a cave the story puts somewhere of its own after.
  g.buffer.push(...level);
  g.buffer.sort((a, b) => (a[1] - sort[0]) ** 2 + (a[2] - sort[1]) ** 2 - ((b[1] - sort[0]) ** 2 + (b[2] - sort[1]) ** 2));
  g.buffer.push(...forced);
  markCells(g, cx, cy, 1, 1);
  out.pieces = level;
  return out;
}

/**
 * A multiplayer map grown in one go before the game (multiplayer.tcl: `lg_tp_addtemplatesets " $Zone.Std "`, its
 * templates as presets in the area 16 in from each side, `lg_set_leveltype base`, `lg_start`, `lg_get_level`): the
 * zone's pool (`pre`: urw_, swf_, kris_, lava_; its cave pieces' value), the presets at their places (world tiles), the
 * share of the area the growth aims to fill (TempRatio). Every placement in world tiles, the presets' first; or null when
 * the run fails (a preset that can't stand where it is put, a door no piece closes).
 */
export function growMap(cat: Catalog, zone: string, presets: [string, number, number][], map: { w: number; h: number }, opt: number, rand: () => number): { pieces: [string, number, number][]; why: string } {
  const pre = { Urwald: "urw_", Metall: "swf_", Kristall: "kris_", Lava: "lava_" }[zone] ?? "urw_";
  const tune = ZONES[zone] ?? ZONES.Urwald;
  const g = newGrowth();
  const dice = new Dice({ rand, count: () => 0, tunnel: () => false }, g, map);
  const grower = newGrower(cat, g, dice, { pre, hol: tune.hol });
  const area = { x0: 16, y0: 16, x1: map.w - 16, y1: map.h - 16 };
  const forced = presets.map(([n, x, y]): [string, number, number] => [n, x - area.x0, y - area.y0]);
  const pieces = grower.grow({ area, forced, ways: [], courts: [], share: { least: 0, opt, max: 1 } });
  return { pieces, why: pieces.length ? "" : grower.fail };
}

/**
 * The story's hooks that bring Fenris's halls (story.tcl generate_next :257-263, `fill_temp_buffer`): the jungle's first
 * troll fortress his throne room (lava_unq_fenris_001 at x 4, 50 under the window's top), the sunken ship's stairs his
 * throne in the water (002 at 4, 8), the crystal world's old castle his lava bath (003 at 12, 8) and a second throne
 * room (001 at 44, 8).
 */
const HALLS: Record<string, [string, number, number][]> = {
  urw_unq_troll_001_a: [["lava_unq_fenris_001", 4, 50]],
  swf_unq_tit_treppe: [["lava_unq_fenris_002", 4, 8]],
  kris_unq_altesandburg: [["lava_unq_fenris_003", 12, 8], ["lava_unq_fenris_001", 44, 8]],
};

/** sm_set_temp: placements recorded; a story cave is used when placed (a composite when all its pieces are). */
function setTemps(cat: Catalog, g: Growth, level: [string, number, number][]) {
  for (const [n, x, y] of level) {
    g.placed.push([n, x, y]);
    for (const t of cat.temps) {
      if (g.used.includes(t.name)) continue;
      if (t.name === n) {
        g.used.push(t.name);
        continue;
      }
      const grp = cat.groups[t.name];
      if (!grp || !grp.subs.some((s) => s[0] === n)) continue;
      const seen = (g.seen[t.name] ??= []);
      if (!seen.includes(n)) seen.push(n);
      // (A composite may hold a piece more than once: the metal world's Knocker village has its door twice.)
      if (seen.length >= new Set(grp.subs.map((x) => x[0])).size) g.used.push(t.name);
    }
  }
}

/** The next piece to stamp (load_next): the buffer's first. */
export function nextStamp(g: Growth): [string, number, number] | null {
  return g.buffer.shift() ?? null;
}

// ---- where a generation grows, and what it must hold (CStoryMgr's level info and start) ------------------------

/** A rect of story-map cells. */
interface Cells {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the story map settled for a generation: the free cells round the scan cell, the rect fitted in them, the cave. */
interface Frame {
  free: Cells;
  scan: [number, number];
  rect: Cells;
  cave: string;
}

/** The dice and the map, for the story map's part and the grower's. */
class Dice {
  private w: World;
  private g: Growth;
  private map: { w: number; h: number };
  constructor(w: World, g: Growth, map: { w: number; h: number }) {
    this.w = w;
    this.g = g;
    this.map = map;
  }
  /** 0 .. 1. */
  chance = () => this.w.rand();
  /** A 15-bit roll. */
  roll = () => Math.floor(this.w.rand() * 32768);
  /** 0 .. n - 1 (0 for none). */
  below = (n: number) => (n <= 0 ? 0 : Math.floor(this.w.rand() * n));
  /** A piece at map tiles: 8 inside the map's window, over no stamped template. */
  onMap = (p: CatPiece, x: number, y: number): boolean => {
    const off = this.g.off ?? 0;
    if (x < 8 || y < 8 + off || x + p.w >= this.map.w - 8 || y + p.h >= this.map.h + off - 8) return false;
    return !this.g.tpl.some(([tx, ty, tw, th]) => x < tx + tw && tx < x + p.w && y < ty + th && ty < y + p.h);
  };
  /** The same, at a block corner. */
  fits = (p: CatPiece, x: number, y: number) => !((x | y) & 3) && this.onMap(p, x, y);
}

function newGrower(cat: Catalog, g: Growth, dice: Dice, zone: { pre: string; hol: number }): Grower {
  return new Grower(cat.pieces, cat.filter, zone.hol, zone.pre, { roll: dice.roll, onMap: dice.onMap, emitted: (n) => g.emitted[n] ?? 0 });
}

/** A story cave's pieces at their offsets: a composite's, else the template alone (none if a piece is missing). */
function cavePieces(cat: Catalog, grower: Grower, name: string): [Piece, number, number][] | null {
  const grp = groupOf(cat, name);
  const list: [string, number, number][] = grp ? grp.subs : [[name, 0, 0]];
  const out: [Piece, number, number][] = [];
  for (const [n, dx, dy] of list) {
    const p = grower.piece(n);
    if (!p) return null;
    out.push([p, dx, dy]);
  }
  return out;
}

/** How far a story cave reaches (tiles), [0, 0] if one of its pieces is missing. */
function caveSize(cat: Catalog, grower: Grower, name: string): [number, number] {
  const parts = cavePieces(cat, grower, name);
  if (!parts) return [0, 0];
  return [Math.max(0, ...parts.map(([p, dx]) => dx + p.w)), Math.max(0, ...parts.map(([p, , dy]) => dy + p.h))];
}

/** The un-grown cells round a scan cell, widened a cell a side at a time (left, up, down, right) while all free. */
function freeAround(g: Growth, cx: number, cy: number): Cells {
  const r = { x: cx, y: cy, w: 1, h: 1 };
  if (grown(g, cx, cy)) return r;
  const clear = (x: number, y: number, w: number, h: number) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (grown(g, xx, yy)) return false;
    return true;
  };
  const sides = [
    { open: true, ok: () => clear(r.x - 1, r.y, 1, r.h), grow: () => (r.x--, r.w++) },
    { open: true, ok: () => clear(r.x, r.y - 1, r.w, 1), grow: () => (r.y--, r.h++) },
    { open: true, ok: () => clear(r.x, r.y + r.h, r.w, 1), grow: () => r.h++ },
    { open: true, ok: () => clear(r.x + r.w, r.y, 1, r.h), grow: () => r.w++ },
  ];
  for (let round = 0; round < 4096 && sides.some((s) => s.open); round++)
    for (const s of sides) if (s.open) s.ok() ? s.grow() : (s.open = false);
  return r;
}

/**
 * The story cave a generation brings, if any: the candidates not used yet and deep enough, each weighed (how far into
 * its depth band the row is; a `-nonrelevant` cave its own number; one without a band 0.8; a `-zoneborder` cave past
 * its band 1.1 and alone), heaviest first; the first whose dice fall right and that fits the free cells (an
 * `-exclusive` cave also its stone's rows the map across). Its seed size in cells, or none.
 */
function pickCave(cat: Catalog, g: Growth, dice: Dice, grower: Grower, free: Cells, cx: number, cy: number, base: number): { name: string; w: number; h: number } | null {
  const row = cy * MAP.res - base;
  let cands: [CatTemp, number][] = [];
  for (const t of cat.temps) {
    if (g.used.includes(t.name)) continue;
    const lo = Math.min(t.lo, t.hi + 1);
    const hi = Math.max(t.lo, t.hi + 1);
    if (row < lo) continue;
    if (t.mindist && t.mindist[1] > 0 && !g.used.includes(t.mindist[0])) continue;
    if (t.middist && Math.abs(cx - CW / 2) * MAP.res < t.middist) continue;
    const band = hi - lo >= 1;
    const weight = !band ? 0.8 : t.nonrelevant ? t.nonrelevant : (row - lo + 1) / (hi - lo);
    if (band && !t.nonrelevant && weight >= 1 && t.zoneborder) {
      cands = [[t, 1.1]];
      break;
    }
    cands.push([t, weight]);
  }
  sortByWeight(cands, 0, cands.length - 1);
  for (const [t, weight] of cands) {
    if (weight < dice.chance()) continue;
    const [tw, th] = caveSize(cat, grower, t.name);
    const cells = (v: number) => (v > 0 ? cellOf(v + 8) + 1 : 1);
    if (t.exclusive && !stoneRowsFree(cat, g, grower, t, cy, th)) continue;
    if (cells(tw) > free.w || cells(th) > free.h) continue;
    return { name: t.name, w: cells(tw), h: cells(th) };
  }
  return null;
}

/** An `-exclusive` cave's stone: the rows of its `-stoneidx` piece (else its own) from the scan row, free the map across less 8 cells a side. */
function stoneRowsFree(cat: Catalog, g: Growth, grower: Grower, t: CatTemp, cy: number, th: number): boolean {
  const sub = t.stoneidx !== undefined ? groupOf(cat, t.name)?.subs[t.stoneidx] : undefined;
  const sp = sub ? grower.piece(sub[0]) : undefined;
  const top = cy + (sub && sp ? cellOf(sub[2]) : 0);
  const rows = cellOf(sub && sp ? sp.h : th) + 1;
  for (let y = top; y < top + rows; y++) for (let x = 8; x < CW - 8; x++) if (grown(g, x, y)) return false;
  return true;
}

/**
 * A rect of `want` cells grown toward the room's size (at least 24 × 8 where there is room, then a random share of
 * the rest, at most 8 wider than wanted) and set so it holds `at`: centred, random for a story cave, or (`clampTo`)
 * with `at` pulled inside. Null without room.
 */
function fitRect(dice: Dice, room: { x0: number; y0: number; x1: number; y1: number }, at: [number, number], want: [number, number], how: "centre" | "random" | "clamp"): Cells | null {
  const rw = room.x1 - room.x0;
  const rh = room.y1 - room.y0;
  if (rw <= 0 || rh <= 0) return null;
  const grow = (v: number, cap: number, floor: number) => {
    const n = Math.max(v, Math.min(cap, floor));
    return n < cap ? n + dice.below(cap - n) : n;
  };
  const w = grow(want[0], Math.min(rw, Math.max(16, want[0] + 8)), 24);
  const h = grow(want[1], Math.min(rh, Math.max(8, want[1])), 8);
  const span = (lo: number, hi: number, p: number, size: number): [number, number] => {
    const a = Math.max(lo, p - size + 1);
    return [a, Math.max(a, Math.min(p, hi - size))];
  };
  const [xa, xb] = span(room.x0, room.x1, at[0], w);
  const [ya, yb] = span(room.y0, room.y1, at[1], h);
  const place = (a: number, b: number, p: number) => (how === "clamp" ? Math.min(b, Math.max(a, p)) : how === "random" ? a + dice.below(b - a + 1) : Math.trunc((b - a) / 2) + a);
  const x = place(xa, xb, at[0]);
  const y = place(ya, yb, at[1]);
  return { x, y, w, h };
}

/** The free cells round a scan cell, the story cave it may bring, and the rect fitted for it. */
function frameAt(cat: Catalog, g: Growth, dice: Dice, grower: Grower, cx: number, cy: number, base: number): Frame {
  const free = freeAround(g, cx, cy);
  if (grown(g, cx, cy)) return { free, scan: [cx, cy], rect: { x: cx, y: cy, w: 1, h: 1 }, cave: "" };
  const cave = pickCave(cat, g, dice, grower, free, cx, cy, base);
  const room = { x0: free.x, y0: free.y, x1: free.x + free.w, y1: free.y + free.h };
  const rect = fitRect(dice, room, [cx, cy], cave ? [cave.w, cave.h] : [1, 1], cave ? "random" : "centre")!;
  return { free, scan: [cx, cy], rect, cave: cave?.name ?? "" };
}

/** The dig's direction bits (latch.dir: 1 up, 2 down, 4 left, 8 right) as a door side and a step in tiles. */
const DIG: Record<number, { side: number; step: [number, number] }> = {
  1: { side: 1, step: [0, -4] },
  2: { side: 3, step: [0, 4] },
  4: { side: 0, step: [-4, 0] },
  8: { side: 2, step: [4, 0] },
};

/** A 4 × 4 of the pool with its one door on `side`, or (down through) a left-right corridor; at random. */
function startPiece(grower: Grower, dice: Dice, side: number, through: boolean): Piece | null {
  const lr = (p: Piece) => p.d.length === 2 && new Set(p.d.map((d) => d[2])).size === 2 && p.d.every((d) => d[2] === 0 || d[2] === 2);
  const c = grower.pool.filter((p) => p.w === 4 && p.h === 4 && (through ? lr(p) : p.d.length === 1 && p.d[0][2] === side));
  return c.length ? c[(dice.roll() * c.length) >> 15] : null;
}

/**
 * Where the start piece goes: one cell past the breakthrough in the dig's direction, walked on up to 4 cells until
 * one fits; the breakthrough's cell must still be planned tunnel.
 */
function anchorStart(g: Growth, w: World, dice: Dice, grower: Grower): { x: number; y: number; p: Piece; at: [number, number]; dir: number } | null {
  const l = g.latch;
  const dig = l ? DIG[l.dir] : undefined;
  if (!l || !dig) return null;
  const at: [number, number] = [l.x & ~3, l.y & ~3];
  for (let k = 1; k <= 4; k++) {
    if (!w.tunnel(at[0] + 2, at[1] + 2)) return null;
    const p = startPiece(grower, dice, dig.side, l.dir === 2);
    if (!p) return null;
    const x = at[0] + dig.step[0] * k;
    const y = at[1] + dig.step[1] * k;
    if (dice.fits(p, x, y)) return { x, y, p, at, dir: l.dir };
  }
  return null;
}

/**
 * A story cave's rect, set again once the start is known: big enough for the cave and the walk to it, cut to the free
 * cells on the far side of the scan cell; going up or down, its door's column put at the scan cell.
 */
function aimRect(cat: Catalog, dice: Dice, grower: Grower, f: Frame, start: NonNullable<ReturnType<typeof anchorStart>>): Cells | null {
  const [utW, utH] = caveSize(cat, grower, f.cave);
  if (utW <= 0 || utH <= 0) return f.rect;
  const [cX, cY] = f.scan;
  const dir = start.dir;
  const walk = Math.abs(start.y - start.at[1]) + 4 + Math.abs(start.x - start.at[0]);
  const sideways = dir === 4 || dir === 8;
  const room = { x0: f.free.x, y0: f.free.y, x1: f.free.x + f.free.w, y1: f.free.y + f.free.h };
  // The room on the dig's far side only (going down or right, the near part cut off and the far end with it).
  if (dir === 1) room.y1 = Math.min(room.y1, cY);
  else if (dir === 4) room.x1 = Math.min(room.x1, cX);
  else if (dir === 2 && cY > room.y0) (room.y1 -= cY - room.y0), (room.y0 = cY);
  else if (dir === 8 && cX > room.x0) (room.x1 -= cX - room.x0), (room.x0 = cX);
  const want: [number, number] = [cellOf(utW + (sideways ? walk : 0) + 8) + 1, cellOf(utH + (sideways ? 0 : walk) + 8) + 1];
  let at: [number, number] = [cX, cY];
  if (!sideways) {
    const grp = groupOf(cat, f.cave);
    const first = cat.temps.find((t) => t.name === f.cave)?.digconnect?.[0] ?? 0;
    const doorX = grp ? (grp.subs[first] ?? grp.subs[0])[1] : 0;
    const wc = cellOf(utW);
    const left = doorX < 5;
    const right = !left && utW <= doorX;
    const hint = left ? cX + 2 : right ? cX - wc - 2 : cX - cellOf(doorX);
    at = [Math.min(Math.max(room.x0, Math.min(hint, room.x1 - wc)), cX), cY];
  }
  return fitRect(dice, room, at, want, sideways ? "random" : "clamp");
}

/**
 * The run a generation asks for (lg_set_starttemplatepro): the start piece forced (near the rect's side edge the
 * one-door kind), the story cave forced at up to 4 random spots off the dig's side with a way to the start and its
 * courtyards kept free. Null: no dig mark to grow from.
 */
function startJob(cat: Catalog, g: Growth, w: World, dice: Dice, grower: Grower, f: Frame): { job: Job; rect: Cells; cave: string } | null {
  const start = anchorStart(g, w, dice, grower);
  if (!start) return null;
  let rect = f.rect;
  let cave = f.cave;
  if (cave && f.free.w > 0 && f.free.h > 0) {
    const aimed = aimRect(cat, dice, grower, f, start);
    if (aimed) rect = aimed;
    else (rect = { x: f.scan[0], y: f.scan[1], w: 1, h: 1 }), (cave = "");
  }
  const ox = rect.x * 4;
  const oy = rect.y * 4;
  const job: Job = { area: { x0: ox, y0: oy, x1: (rect.x + rect.w) * 4, y1: (rect.y + rect.h) * 4 }, forced: [], ways: [], courts: [], share: { least: 0, opt: 0.1, max: 1 } };
  const { side, step } = DIG[start.dir];
  const walkedX = step[0] ? Math.abs(start.x - start.at[0]) + 4 : 0;
  const walkedY = step[1] ? Math.abs(start.y - start.at[1]) + 4 : 0;
  const edge = start.at[0] - ox + walkedX;
  const nearEdge = rect.w > 0 && (edge < 5 || edge >= rect.w * 4 - 4);
  const piece = (nearEdge && startPiece(grower, dice, start.dir === 2 ? 3 : side, false)) || start.p;
  job.forced.push([piece.n, start.x - ox, start.y - oy]);
  const parts = cave ? cavePieces(cat, grower, cave) : null;
  if (parts?.length) {
    const extW = Math.max(...parts.map(([p, dx]) => dx + p.w));
    const extH = Math.max(...parts.map(([p, , dy]) => dy + p.h));
    // The room for its corner: 4 in from the area's edges, and off the side the dig comes from.
    const lim = { x0: 4, y0: 4, x1: rect.w * 4 - extW - 4, y1: rect.h * 4 - extH - 4 };
    if (start.dir === 1) lim.y1 -= 4 + walkedY;
    else if (start.dir === 2) lim.y0 += walkedY + 4;
    else if (start.dir === 4) lim.x1 -= 4 + walkedX;
    else if (start.dir === 8) lim.x0 = walkedX + 8;
    lim.x0 = (lim.x0 + 3) & ~3;
    lim.y0 = (lim.y0 + 3) & ~3;
    for (let k = 0; k < 4 && lim.x0 <= lim.x1 && lim.y0 <= lim.y1; k++) {
      const px = lim.x0 + dice.below(Math.trunc((lim.x1 - lim.x0) / 4) + 1) * 4;
      const py = lim.y0 + dice.below(Math.trunc((lim.y1 - lim.y0) / 4) + 1) * 4;
      if (!parts.every(([p, dx, dy]) => dice.fits(p, ox + px + dx, oy + py + dy))) continue;
      job.ways.push({ src: 0, dst: job.forced.length });
      for (const [p, dx, dy] of parts) job.forced.push([p.n, px + dx, py + dy]);
      for (const [x0, y0, x1, y1, type] of groupOf(cat, cave)?.mat ?? []) if (type === 0) job.courts.push([px + x0, py + y0, px + x1, py + y1]);
      break;
    }
    // Not placed (no room in this rect): it waits for a later, bigger one; its ring pieces stay out of this run's pool.
  }
  return { job, rect, cave };
}
