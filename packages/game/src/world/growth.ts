// The jungle grows as you dig, as the original's: CStoryMgr (the story map, the dig latch, the free rect and the story
// caves) and CLevelGenerator (the lg_* grower), driven by story.tcl's idle state, `generate_next` and `load_next`.
// After Diggles-Unity Docs/WORLDGEN_ORIGINAL_RE.md (the decompiled laws, cited by function and line) and its ports
// Assets/Diggles/Runtime/World/LevelGenerator.cs and Tcl/Engine/DigglesTclEngine.cs (CmdSmGetLevelInfo,
// CmdLgSetStartTemplatePro, StoryDigNotify, lg_get_level); the pieces come from the original's templates
// (re/tools/world_catalog.ts → game-assets/world/urwald.json).
//
// The chain: a dig of a planned tunnel toward rock nobody grew yet adds pressure (DigNotify: +2 sideways, +4 down, +1
// up); past 32 it latches a breakthrough one cell ahead. Every 0.5 s the StoryMgr streams one waiting piece into the
// world (load_next) or, with none waiting, takes the latch (sm_scan) and generates: the free rect of un-grown cells
// around it (sm_get_level_info), maybe one of the story's own caves (by depth and dice, if it fits), a start piece one
// cell past the breakthrough facing on (lg_set_starttemplatepro), and a cluster grown from it door to door until every
// door is mated or capped (lg_start); a cluster that can't close fails whole, and the next dig there tries again.
// Pure: no files, no DOM. Coordinates are world tiles (the original's 512 × 640 map); the story map's cells are 4 × 4.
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
  const gen = new Generator(cat, g, w, { pre: zone?.pre ?? "urw_", hol: tune.hol, base: zone ? base : 0 });
  const info = gen.levelInfo(cx, cy);
  if (info.w * MAP.res < 16 || info.h * MAP.res < 16) return markCells(g, cx, cy, 1, 1), (out.why = `too small: ${info.w}x${info.h} cells at ${info.x},${info.y}`), out;
  const pro = gen.startTemplatePro(info);
  if (pro.utemp === "nodigmark") return markCells(g, cx, cy, 1, 1), (out.why = "no dig mark"), out;
  if (pro.w * MAP.res < 16 || pro.h * MAP.res < 16) return markCells(g, cx, cy, 1, 1), (out.why = "too small"), out;
  // A story cave: the ring pieces out of the pool (lg_tp_setfilter " $zone.Std.Gsg ", the engine removes them).
  if (pro.utemp) gen.pool = gen.pool.filter((p) => p.g !== "Gsg");
  // define_obj_counts: a deficit of a wanted class steers the cost toward pieces bringing it (lg_set_objcount c 0 n 32).
  for (const [cls, want] of Object.entries(tune.oc)) {
    const have = cls === "Pilz" ? w.count(["Pilz"]) + Math.trunc(w.count(["Pilzhut", "Pilzstamm"]) / 3) : w.count([cls]);
    if (want - have > 0) gen.objCons.set(cls, { min: 0, max: want - have, stride: 32 });
  }
  const level = gen.start();
  out.utemp = pro.utemp;
  if (!level.length) {
    // A failed generation marks nothing and keeps the weight: the next dig there latches again (story.tcl :210-221).
    if (g.failcount >= 4) g.failcount = 0;
    g.failcount++;
    out.why = gen.fail || "nothing placed";
    return out;
  }
  // lg_get_level (the engine): every placement's cells grown, the pressure gone, object pieces counted as emitted.
  for (const [n, x, y] of level) {
    const p = gen.piece(n)!;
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
  const ex = pro.utemp ? cat.temps.find((t) => t.name === pro.utemp && t.exclusive) : undefined;
  if (ex) {
    const sub = ex.stoneidx !== undefined ? groupOf(cat, ex.name)?.subs[ex.stoneidx]?.[0] : undefined;
    const own = new Set(sub ? [sub] : (groupOf(cat, ex.name)?.subs.map((x) => x[0]) ?? [ex.name]));
    const at = level.filter(([n]) => own.has(n));
    if (at.length) {
      const y0 = Math.min(...at.map(([, , y]) => y));
      const y1 = Math.max(...at.map(([n, , y]) => y + gen.piece(n)!.h));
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
  const gen = new Generator(cat, g, { rand, count: () => 0, tunnel: () => false }, { pre, hol: tune.hol, base: 0 }, map);
  const area = { x0: 16, y0: 16, x1: map.w - 16, y1: map.h - 16 };
  gen.presets(presets.map(([n, x, y]) => [n, x - area.x0, y - area.y0]), area, opt);
  const pieces = gen.start();
  return { pieces, why: pieces.length ? "" : gen.fail };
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

// ---- the generator (CStoryMgr's level info and start, CLevelGenerator) -------------------------------------------

interface Piece extends CatPiece {
  value: number;
  total: number;
  sides: number;
  placed: number;
}

interface Door {
  x: number;
  y: number;
  dir: number;
}

const INT_MAX = 2147483647;
/** The engine: the margin painted on a grown piece's doorless sides. */
const MARGIN = 4;

class Generator {
  private pieces = new Map<string, Piece>();
  pool: Piece[];
  objCons = new Map<string, { min: number; max: number; stride: number }>();
  fail = "";
  // sm_get_level_info's results (+0x38..+0x64)
  private raw = { x: 0, y: 0, w: 0, h: 0 };
  private scanX = 0;
  private scanY = 0;
  private rect = { x: 0, y: 0, w: 0, h: 0 };
  private utemp = "";
  // lg_set_starttemplatepro's records (+0x194, +0xa4, +0x17c)
  private forced: [string, number, number][] = [];
  private connections: { src: number; dst: number }[] = [];
  private reserved: [number, number, number, number][] = [];
  // the run (lg_start)
  private area = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private aw = 0;
  private ah = 0;
  private grid = new Int32Array(0);
  private filled = 0;
  private frontier: Door[] = [];
  private placedList: { p: Piece; x: number; y: number; flag: number }[] = [];
  private objPlaced = new Map<string, number>();
  private objPieces: [number, number, number][] = [];
  private seedState = -1;
  private ratio = { a: 0, opt: 0.1, max: 1 };
  private varAccum = 0;
  private buckets: Map<number, Piece[]> | null = null;

  private cat: Catalog;
  private g: Growth;
  private w: World;

  /** The zone's own: its files' prefix, its cave pieces' value, where it begins (the depth bands count from there). */
  private zone: { pre: string; hol: number; base: number };

  /** The map's size (`map create`): the campaign's 512 × 640, a multiplayer map's own (world/multi.ts). */
  private map: { w: number; h: number };

  constructor(cat: Catalog, g: Growth, w: World, zone: { pre: string; hol: number; base: number }, map: { w: number; h: number } = MAP) {
    this.zone = zone;
    this.map = map;
    this.cat = cat;
    this.g = g;
    this.w = w;
    for (const p of cat.pieces) {
      let sides = 0;
      for (const [, , d] of p.d) sides |= d === 1 ? 1 : d === 2 ? 2 : d === 3 ? 4 : 8;
      const total = Object.values(p.oc ?? {}).reduce((a, b) => a + b, 0);
      this.pieces.set(p.n, { ...p, value: p.g === "Hol" ? zone.hol : 1, total, sides, placed: 0 });
    }
    // lg_tp_clear; lg_tp_addtemplatesets "$zone.Std"; lg_tp_objfilter {Troll Zwerg} (the catalog's pool order).
    this.pool = [...this.pieces.values()].filter((p) => p.g && p.n.startsWith(zone.pre));
  }

  piece(n: string): Piece | undefined {
    return this.pieces.get(n.replace(/\.tcl$/, ""));
  }

  /** rand & 0x7fff */
  private r15 = () => Math.floor(this.w.rand() * 32768);
  /** System.Random.Next(n) */
  private next = (n: number) => (n <= 0 ? 0 : Math.floor(this.w.rand() * n));

  /** A story cave's size: a composite's extent, else its template's. */
  private tempSize(name: string): [number, number] {
    const grp = groupOf(this.cat, name);
    if (grp) {
      let w = 0;
      let h = 0;
      for (const [n, dx, dy] of grp.subs) {
        const p = this.piece(n);
        if (!p) return [0, 0];
        w = Math.max(w, dx + p.w);
        h = Math.max(h, dy + p.h);
      }
      return [w, h];
    }
    const p = this.piece(name);
    return p ? [p.w, p.h] : [0, 0];
  }

  /**
   * The engine, the free-rect fit: grows the seed (cells) toward the raw rect's room and places it to contain the
   * point; mode 1 centred (random with a story cave), mode 4 the point clamped into the band.
   */
  private fit(minX: number, minY: number, maxX: number, maxY: number, pt: { x: number; y: number; w: number; h: number }, mode: number, utemp: boolean): boolean {
    const rw = maxX - minX;
    const rh = maxY - minY;
    if (rw <= 0 || rh <= 0) return false;
    const tw = Math.min(rw, Math.max(16, pt.w + 8));
    const th = Math.min(rh, Math.max(8, pt.h));
    while (pt.w < tw && pt.w < 24) pt.w++;
    if (pt.w < tw) pt.w += this.next(tw - pt.w);
    while (pt.h < th && pt.h < 8) pt.h++;
    if (pt.h < th) pt.h += this.next(th - pt.h);
    const xMin = Math.max(minX, pt.x - pt.w + 1);
    let xMax = Math.min(pt.x, maxX - pt.w);
    const yMin = Math.max(minY, pt.y - pt.h + 1);
    let yMax = Math.min(pt.y, maxY - pt.h);
    if (xMax < xMin) xMax = xMin;
    if (yMax < yMin) yMax = yMin;
    if (mode === 4) (pt.x = Math.min(xMax, Math.max(xMin, pt.x))), (pt.y = Math.min(yMax, Math.max(yMin, pt.y)));
    else if (utemp) (pt.x = xMin + this.next(xMax - xMin + 1)), (pt.y = yMin + this.next(yMax - yMin + 1));
    else (pt.x = Math.trunc((xMax - xMin) / 2) + xMin), (pt.y = Math.trunc((yMax - yMin) / 2) + yMin);
    return true;
  }

  /** sm_get_level_info (the engine): the raw free rect, the story cave's pick, the rect fitted around the scan cell. */
  levelInfo(cx: number, cy: number): { x: number; y: number; w: number; h: number; utemp: string } {
    const g = this.g;
    let rx = cx;
    let ry = cy;
    let rw = 1;
    let rh = 1;
    const ok0 = !grown(g, cx, cy);
    const free = (sx: number, sy: number, sw: number, sh: number) => {
      for (let y = sy; y < sy + sh; y++) for (let x = sx; x < sx + sw; x++) if (grown(g, x, y)) return false;
      return true;
    };
    let gl = ok0;
    let gu = ok0;
    let gd = ok0;
    let gr = ok0;
    for (let guard = 0; (gl || gu || gd || gr) && guard < 4096; guard++) {
      if (gl) free(rx - 1, ry, 1, rh) ? (rx--, rw++) : (gl = false);
      if (gu) free(rx, ry - 1, rw, 1) ? (ry--, rh++) : (gu = false);
      if (gd) free(rx, ry + rh, rw, 1) ? rh++ : (gd = false);
      if (gr) free(rx + rw, ry, 1, rh) ? rw++ : (gr = false);
    }
    // The story cave (candidates in registration order: used ones out, too shallow ones out, the dice, the fit).
    this.utemp = "";
    const wy = cy * MAP.res - this.zone.base;
    let seedW = 1;
    let seedH = 1;
    if (ok0) {
      // The candidates with their weights (the engine): a cave in its band weighs how far through the band the row
      // is, a `-nonrelevant` one its own number, one without a band 0.8; a `-zoneborder` cave whose band is past weighs
      // 1.1 and stands alone.
      let cands: [CatTemp, number][] = [];
      for (const t of this.cat.temps) {
        if (g.used.includes(t.name)) continue;
        const lo = Math.min(t.lo, t.hi + 1);
        const hi = Math.max(t.lo, t.hi + 1);
        if (wy < lo) continue;
        if (t.mindist && t.mindist[1] > 0 && !g.used.includes(t.mindist[0])) continue;
        if (t.middist && Math.abs(cx - CW / 2) * MAP.res < t.middist) continue;
        let weight = 0.8;
        if (hi - lo >= 1) {
          if (t.nonrelevant) weight = t.nonrelevant;
          else {
            weight = (wy - lo + 1) / (hi - lo);
            if (weight >= 1 && t.zoneborder) {
              cands = [[t, 1.1]];
              break;
            }
          }
        }
        cands.push([t, weight]);
      }
      // Heaviest first (the engine's own quicksort: its order among equals is kept), then each its dice,
      // an `-exclusive` cave its free rows, and the fit.
      sortByWeight(cands, 0, cands.length - 1);
      for (const [t, weight] of cands) {
        if (weight < this.w.rand()) continue;
        const [tw, th] = this.tempSize(t.name);
        const sW = tw > 0 ? cellOf(tw + 8) + 1 : 1;
        const sH = th > 0 ? cellOf(th + 8) + 1 : 1;
        if (t.exclusive) {
          // The rows of the piece `-stoneidx` names (else the cave's own), from the scan cell's row, free over the
          // map's whole width less 8 cells a side: where `sm_draw_stone -exlimit` will lay its stone.
          const sub = t.stoneidx !== undefined ? groupOf(this.cat, t.name)?.subs[t.stoneidx] : undefined;
          const sp = sub ? this.piece(sub[0]) : undefined;
          const row = cy + (sub && sp ? cellOf(sub[2]) : 0);
          const rows = cellOf(sub && sp ? sp.h : th) + 1;
          if (!free(8, row, CW - 16, rows)) continue;
        }
        if (sW > rw || sH > rh) continue;
        this.utemp = t.name;
        seedW = sW;
        seedH = sH;
        break;
      }
    }
    this.raw = { x: rx, y: ry, w: rw, h: rh };
    this.scanX = cx;
    this.scanY = cy;
    const pt = { x: cx, y: cy, w: seedW, h: seedH };
    if (ok0) this.fit(rx, ry, rx + rw, ry + rh, pt, 1, !!this.utemp);
    this.rect = pt;
    return { ...pt, utemp: this.utemp };
  }

  /** The engine: a piece at a world tile, 4-aligned, 8 inside the map, over no stamped template. */
  private probe(p: Piece, wx: number, wy: number): boolean {
    if ((wx | wy) & 3) return false;
    if (wx < 8 || wy < 8 + (this.g.off ?? 0) || wx + p.w >= this.map.w - 8 || wy + p.h >= this.map.h + (this.g.off ?? 0) - 8) return false;
    for (const [x, y, w, h] of this.g.tpl) if (wx < x + w && x < wx + p.w && wy < y + h && y < wy + p.h) return false;
    return true;
  }

  /** The engine: the start piece, a 4 × 4 of the pool with one door facing on (down through: left and right). */
  private startPiece(side: number, through: boolean): Piece | null {
    const c = this.pool.filter((p) => p.w === 4 && p.h === 4 && (through ? p.d.length === 2 && ((p.d[0][2] === 0 && p.d[1][2] === 2) || (p.d[0][2] === 2 && p.d[1][2] === 0)) : p.d.length === 1 && p.d[0][2] === side));
    return c.length ? c[(this.r15() * c.length) >> 15] : null;
  }

  /**
   * lg_set_starttemplatepro (the engine): the start piece one cell past the breakthrough (the pre-step), walked on
   * up to 4 cells; with a story cave the rect re-placed to run on in the dig's direction (the engine) and the cave
   * placed away from the breakthrough, its pieces forced, a corridor to the start piece.
   */
  startTemplatePro(info: { x: number; y: number; w: number; h: number; utemp: string }): { x: number; y: number; w: number; h: number; utemp: string } {
    const latch = this.g.latch;
    this.forced = [];
    this.connections = [];
    this.reserved = [];
    const dir = latch?.dir ?? 0;
    const side = dir === 1 ? 1 : dir === 2 ? 3 : dir === 4 ? 0 : dir === 8 ? 2 : -1;
    const through = dir === 2;
    const stepX = dir === 4 ? -4 : dir === 8 ? 4 : 0;
    const stepY = dir === 1 ? -4 : dir === 2 ? 4 : 0;
    let anchored: { x: number; y: number; p: Piece } | null = null;
    if (latch && side >= 0) {
      const lx = latch.x & ~3;
      const ly = latch.y & ~3;
      let wx = lx + stepX;
      let wy = ly + stepY;
      for (let k = 0; k < 4 && !anchored; k++) {
        // The latch cell's centre must stay planned (a miss fails every step alike: "nodigmark").
        if (!this.w.tunnel(lx + 2, ly + 2)) break;
        const p = this.startPiece(side, through);
        if (!p) break;
        if (this.probe(p, wx, wy)) anchored = { x: wx, y: wy, p };
        wx += stepX;
        wy += stepY;
      }
    }
    if (!anchored || !latch) return (this.utemp = ""), { ...this.rect, utemp: "nodigmark" };
    const lx = latch.x & ~3;
    const ly = latch.y & ~3;
    // The engine: a story cave's rect sized for it and the walk, its dig side at the scan cell.
    if (this.utemp && this.raw.w > 0 && this.raw.h > 0) {
      const [utW, utH] = this.tempSize(this.utemp);
      if (utW > 0 && utH > 0) {
        const cX = this.scanX;
        const cY = this.scanY;
        const dist = Math.abs(anchored.y - ly) + 4 + Math.abs(anchored.x - lx);
        let minX = this.raw.x;
        let minY = this.raw.y;
        let maxX = this.raw.x + this.raw.w;
        let maxY = this.raw.y + this.raw.h;
        if (dir === 1) maxY = Math.min(maxY, cY);
        else if (dir === 2) {
          const d = cY - minY;
          if (d > 0) (maxY -= d), (minY = cY);
        } else if (dir === 4) maxX = Math.min(maxX, cX);
        else if (dir === 8) {
          const d = cX - minX;
          if (d > 0) (maxX -= d), (minX = cX);
        }
        const pt = { x: cX, y: cY, w: cellOf(utW + (dir === 4 || dir === 8 ? dist : 0) + 8) + 1, h: cellOf(utH + (dir === 1 || dir === 2 ? dist : 0) + 8) + 1 };
        let mode = 1;
        if (dir === 1 || dir === 2) {
          // The engine / the engine: up or down, the cave's connect door's column at the scan cell.
          const utWc = cellOf(utW);
          const grp = groupOf(this.cat, this.utemp);
          const t = this.cat.temps.find((x) => x.name === this.utemp);
          const a = t?.digconnect?.[0] ?? 0;
          const doorX = grp ? (grp.subs[a] ?? grp.subs[0])[1] : 0;
          const utDir = doorX < 5 ? 3 : utW <= doorX ? 2 : 1;
          let hint = utDir === 1 ? cX - cellOf(doorX) : utDir === 2 ? cX - utWc - 2 : cX + 2;
          if (maxX - utWc < hint) hint = maxX - utWc;
          if (hint < minX) hint = minX;
          pt.x = Math.min(hint, cX);
          mode = 4;
        }
        if (this.fit(minX, minY, maxX, maxY, pt, mode, true)) this.rect = pt;
        else (this.rect = { x: cX, y: cY, w: 1, h: 1 }), (this.utemp = "");
      }
    }
    const R = this.rect;
    this.setArea(R.x * 4, R.y * 4, (R.x + R.w) * 4, (R.y + R.h) * 4);
    // The near-border swap (:261-273): a start piece near the rect's side edge gets the single onward door.
    let piece = anchored.p;
    const walkedX = stepX ? Math.abs(anchored.x - lx) + 4 : 0;
    const relX = lx - R.x * 4 + walkedX;
    if (R.w > 0 && (relX < 5 || relX >= R.w * 4 - 4)) piece = this.startPiece(through ? 3 : side, false) ?? piece;
    this.forced.push([piece.n, anchored.x - R.x * 4, anchored.y - R.y * 4]);
    // The story cave away from the breakthrough: up to 4 random spots off the dig side (:281-503).
    if (this.utemp) {
      const grp = groupOf(this.cat, this.utemp);
      const entries: [string, number, number][] = grp ? grp.subs : this.piece(this.utemp) ? [[this.utemp, 0, 0]] : [];
      let extW = 0;
      let extH = 0;
      for (const [n, dx, dy] of entries) {
        const p = this.piece(n);
        if (!p) {
          extW = -1;
          break;
        }
        extW = Math.max(extW, dx + p.w);
        extH = Math.max(extH, dy + p.h);
      }
      const areaW = R.w * 4;
      const areaH = R.h * 4;
      if (entries.length && extW > 0) {
        let minX = 4;
        let maxX = areaW - extW - 4;
        let minY = 4;
        let maxY = areaH - extH - 4;
        const wD = stepX ? Math.abs(anchored.x - lx) + 4 : 0;
        const hD = stepY ? Math.abs(anchored.y - ly) + 4 : 0;
        if (dir === 1) maxY -= 4 + hD;
        else if (dir === 2) minY += hD + 4;
        else if (dir === 4) maxX -= 4 + wD;
        else if (dir === 8) minX = wD + 8;
        minX = (minX + 3) & ~3;
        minY = (minY + 3) & ~3;
        for (let k = 0; k < 4 && minX <= maxX && minY <= maxY; k++) {
          const px = minX + this.next(Math.trunc((maxX - minX) / 4) + 1) * 4;
          const py = minY + this.next(Math.trunc((maxY - minY) / 4) + 1) * 4;
          if (!entries.every(([n, dx, dy]) => this.probe(this.piece(n)!, R.x * 4 + px + dx, R.y * 4 + py + dy))) continue;
          const rec = this.forced.length;
          for (const [n, dx, dy] of entries) this.forced.push([n, px + dx, py + dy]);
          this.connections.push({ src: 0, dst: rec });
          for (const [x0, y0, x1, y1, type] of grp?.mat ?? []) if (type === 0) this.reserved.push([px + x0, py + y0, px + x1, py + y1]);
          break;
        }
        // Not placed (it doesn't fit this rect): it waits for a later, bigger one; the name stays (the ring pieces
        // stay out of this generation's pool, as the native's record keeps it).
      }
    }
    return { ...R, utemp: this.utemp };
  }

  private setArea(x0: number, y0: number, x1: number, y1: number) {
    this.area = { x0, y0, x1, y1 };
  }

  /**
   * A whole map's run (multiplayer.tcl: `lg_set_templateratio 0 $TempRatio 1.0`, `lg_set_area 16 16 W-16 H-16`, each
   * of the map's templates `lg_add_preset` at its place in the area, `lg_start`): the presets forced, then grown from
   * their open doors until every door is mated or capped.
   */
  presets(forced: [string, number, number][], area: { x0: number; y0: number; x1: number; y1: number }, opt: number) {
    this.forced = forced;
    this.connections = [];
    this.reserved = [];
    this.ratio = { a: 0, opt, max: 1 };
    this.setArea(area.x0, area.y0, area.x1, area.y1);
  }

  /** lg_start (the engine): forced pieces, corridors, courtyards kept clear, then grow from the frontier's head door until it closes. */
  start(): [string, number, number][] {
    for (const p of this.pieces.values()) p.placed = 0;
    this.aw = Math.max(0, this.area.x1 - this.area.x0);
    this.ah = Math.max(0, this.area.y1 - this.area.y0);
    this.placedList = [];
    this.frontier = [];
    this.objPieces = [];
    this.objPlaced.clear();
    this.buckets = null;
    this.varAccum = 0;
    if (this.aw < 4 || this.ah < 4 || !this.pool.length) return (this.fail = `area ${this.aw}x${this.ah}`), [];
    this.grid = new Int32Array(this.aw * this.ah);
    this.filled = 0;
    this.seedState = -1;
    let anyForced = false;
    for (const [n, gx, gy] of this.forced) {
      const p = this.piece(n);
      if (!p || !this.forcePlace(p, gx, gy)) return (this.fail = `forced ${n} unplaceable at ${gx},${gy}`), this.failed();
      anyForced = true;
    }
    for (const c of this.connections) this.route(c);
    for (const [x0, y0, x1, y1] of this.reserved)
      for (let y = Math.max(0, y0); y < Math.min(this.ah, y1); y++) for (let x = Math.max(0, x0); x < Math.min(this.aw, x1); x++) this.grid[y * this.aw + x] = 1;
    let ok = true;
    do {
      if (!this.seedOrAdvance(anyForced)) return (this.fail = "no seed"), this.failed();
      ok = true;
      for (let guard = 0; this.frontier.length && guard < 8192; guard++) {
        const P = this.frontier[0];
        const costs = this.pool.map((p) => [this.cost(p, P), p] as const).sort((a, b) => a[0] - b[0]);
        ok = false;
        for (const [, p] of costs) {
          for (const [lx, ly, d] of p.d) {
            if (((d - P.dir) & 3) !== 2) continue;
            if (this.tryPlace(p, P.x - lx, P.y - ly, MARGIN, 0, false)) {
              ok = true;
              break;
            }
          }
          if (ok) break;
        }
        if (!ok) break;
      }
    } while (this.filled / (this.aw * this.ah) < this.ratio.a && ok);
    if (!ok) return (this.fail = `closure failed (${this.frontier.length} open doors, ${this.placedList.length} placed)`), this.failed();
    this.prune();
    return this.placedList.map(({ p, x, y }) => [p.n, this.area.x0 + x, this.area.y0 + y]);
  }

  private failed(): [string, number, number][] {
    this.placedList = [];
    return [];
  }

  /** The engine: a forced start needs no seed; else the first 4 × 4 two-door piece at up to 16 random spots. */
  private seedOrAdvance(anyForced: boolean): boolean {
    if (this.seedState === -1 && anyForced) return (this.seedState = -2), true;
    const seed = this.pool.find((p) => p.w === 4 && p.h === 4 && p.d.length === 2) ?? this.pool[0];
    if (!seed) return false;
    const spanX = this.aw - seed.w - 4;
    const spanY = this.ah - seed.h - 4;
    if (spanX <= 0 || spanY <= 0) return false;
    const tries = Math.min(16, ((spanX >> 2) * spanY) >> 2);
    for (let t = 0; t < Math.max(1, tries); t++) {
      const x = ((this.r15() % spanX) & ~3) + 4;
      const y = ((this.r15() % spanY) & ~3) + 4;
      if (this.tryPlace(seed, x, y, 0, 0, false)) return (this.seedState = -2), true;
    }
    return false;
  }

  /** The engine: a door at a spot already open is mated (removed), else opened. */
  private mergeEdges(p: Piece, dx: number, dy: number) {
    for (const [lx, ly, dir] of p.d) {
      const x = lx + dx;
      const y = ly + dy;
      const i = this.frontier.findIndex((f) => f.x === x && f.y === y);
      if (i >= 0) {
        this.frontier[i] = this.frontier[this.frontier.length - 1];
        this.frontier.pop();
      } else this.frontier.push({ x, y, dir });
    }
  }

  /** The engine: every open door 2 inside the area, with a free diagonal cell (not buried). */
  private validate(): boolean {
    const { aw, ah, grid } = this;
    for (const d of this.frontier) {
      if (d.x < 2 || d.y < 2 || d.x > aw - 2 || d.y > ah - 2) return false;
      if (grid[(d.y - 1) * aw + d.x - 1] && grid[(d.y - 1) * aw + d.x] && grid[d.y * aw + d.x - 1] && grid[d.y * aw + d.x]) return false;
    }
    return true;
  }

  /** The engine: a piece at a grid spot, 4-aligned, on free cells, its doorless sides' margin kept, the doors valid. */
  private tryPlace(p: Piece, gx: number, gy: number, margin: number, flag: number, skip: boolean): boolean {
    const { aw, ah, grid } = this;
    if ((gx | gy) & 3 || gx < 0 || gy < 0 || gx + p.w > aw || gy + p.h > ah) return false;
    margin &= ~3;
    for (let y = gy; y < gy + p.h; y++) for (let x = gx; x < gx + p.w; x++) if (grid[y * aw + x]) return false;
    if (!skip) this.mergeEdges(p, gx, gy);
    const f = p.sides;
    const y0 = f & 1 ? gy : Math.max(0, gy - margin);
    const y1 = f & 4 ? gy + p.h : Math.min(ah, gy + p.h + margin);
    const x0 = f & 8 ? gx : Math.max(0, gx - margin);
    const x1 = f & 2 ? gx + p.w : Math.min(aw, gx + p.w + margin);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid[y * aw + x] |= 0x80;
    if (skip || this.validate()) {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid[y * aw + x] = 2;
      this.filled += p.w * p.h;
      for (const [k, v] of Object.entries(p.oc ?? {})) this.objPlaced.set(k, (this.objPlaced.get(k) ?? 0) + v);
      p.placed++;
      this.placedList.push({ p, x: gx, y: gy, flag });
      if (p.total) this.objPieces.push([gx, gy, p.w * p.h]);
      return true;
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid[y * aw + x] &= 0x7f;
    this.mergeEdges(p, gx, gy);
    return false;
  }

  /** The engine: a forced piece, 8 inside the map, over no template, clamped to the area, its doors valid. */
  private forcePlace(p: Piece, gx: number, gy: number): boolean {
    const { aw, ah, grid } = this;
    if ((gx | gy) & 3) return false;
    const wx = this.area.x0 + gx;
    const wy = this.area.y0 + gy;
    if (wx < 8 || wy < 8 + (this.g.off ?? 0) || wx + p.w >= this.map.w - 8 || wy + p.h >= this.map.h + (this.g.off ?? 0) - 8) return false;
    for (const [x, y, w, h] of this.g.tpl) if (wx < x + w && x < wx + p.w && wy < y + h && y < wy + p.h) return false;
    const cx0 = Math.max(0, gx);
    const cy0 = Math.max(0, gy);
    const cx1 = Math.min(aw, gx + p.w);
    const cy1 = Math.min(ah, gy + p.h);
    for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) if (grid[y * aw + x]) return false;
    this.mergeEdges(p, gx, gy);
    for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) grid[y * aw + x] = 2;
    if (!this.validate()) {
      for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) grid[y * aw + x] = 0;
      this.mergeEdges(p, gx, gy);
      return false;
    }
    this.filled += (cx1 - cx0) * (cy1 - cy0);
    this.placedList.push({ p, x: gx, y: gy, flag: 1 });
    return true;
  }

  /** The engine: lower is better; the size pull, the door count's band (1-door caps once 80 % full), object wants. */
  private cost(p: Piece, P: Door): number {
    for (const cls of this.cat.filter) {
      const c = this.objCons.get(cls);
      if (c && (this.objPlaced.get(cls) ?? 0) + (p.oc?.[cls] ?? 0) > c.max) return INT_MAX;
    }
    if (p.total) {
      if ((this.g.emitted[p.n] ?? 0) > 0) return INT_MAX;
      for (const [ox, oy, r] of this.objPieces) if (Math.abs(ox - P.x) * Math.abs(oy - P.y) < r * 1.5) return INT_MAX;
    }
    const total = this.aw * this.ah;
    const progress = this.ratio.opt === 0 ? 1 : this.filled / total / this.ratio.opt;
    if (p.w === 4 && p.h === 4) return 0x7ffffff9 + p.d.length;
    const area = p.w * p.h;
    let over = 1;
    if (area && this.ratio.max) {
      over = (this.filled + area) / total / this.ratio.max;
      if (over > 1) return INT_MAX;
    }
    if ((p.lc ?? INT_MAX) <= p.placed) return INT_MAX;
    const sizeTerm = Math.abs(20 - p.h - p.w) * (2 - progress);
    const edges = p.d.length;
    const band = progress < 0.3 ? Math.abs(3 - edges) : progress < 0.6 ? Math.abs(2.5 - edges) : progress < 0.8 ? Math.abs(2 - edges) : Math.abs(1 - edges) * 10;
    let sum = 0;
    let n = 0;
    for (const cls of this.cat.filter) {
      const c = this.objCons.get(cls);
      if (!c || c.stride === -1) continue;
      n++;
      if (c.stride === 0) {
        sum += 1.3;
        continue;
      }
      const placed = this.objPlaced.get(cls) ?? 0;
      const add = p.oc?.[cls] ?? 0;
      const a1 = progress ? Math.abs(c.stride - placed / progress) : 0;
      const a2 = Math.abs(c.stride - (placed + add) / over);
      sum += (a2 - a1) / c.stride;
    }
    const objPressure = n === 0 ? 1 : Math.abs(sum / n + 1);
    const { aw, ah, grid } = this;
    if (p.tu === 1) {
      if (P.dir !== 0 && P.dir !== 2) return INT_MAX;
      if (P.y - 4 < 0 || P.y + 4 >= ah || P.x < 0 || P.x >= aw) return INT_MAX;
      if (grid[(P.y - 4) * aw + P.x] || grid[(P.y + 4) * aw + P.x]) return 0x7ffffffe;
    } else if (p.tu === 2) {
      if (P.dir !== 1 && P.dir !== 3) return INT_MAX;
      if (P.x - 4 < 0 || P.x + 4 >= aw || P.y < 0 || P.y >= ah) return INT_MAX;
      if (grid[P.y * aw + P.x - 4] || grid[P.y * aw + P.x + 4]) return 0x7ffffffe;
    }
    const capTerm = (p.total ? Math.min(p.gc ?? INT_MAX, 5) : 5) * 200;
    const repeat = p.placed * 250;
    const jitter = this.r15() * (1 / 32768) * (1 - progress);
    const cost = (2 * sizeTerm + band * 100 + capTerm + repeat + jitter + 0.5) * p.value * 100 * objPressure;
    return cost >= INT_MAX ? INT_MAX - 8 : Math.round(cost);
  }

  // ---- the corridor to a story cave (the engine) ----

  private blockFree(cx: number, cy: number): boolean {
    const ox = cx - 2;
    const oy = cy - 2;
    if (ox < 0 || oy < 0 || ox + 4 > this.aw || oy + 4 > this.ah) return false;
    for (let y = oy; y < oy + 4; y++) for (let x = ox; x < ox + 4; x++) if (this.grid[y * this.aw + x]) return false;
    return true;
  }

  /** A start ↔ story cave connection: the first routable pair of open doors, nearest first; unroutable: left out. */
  private route(c: { src: number; dst: number }) {
    const s = this.placedList[c.src];
    const d = this.placedList[c.dst];
    if (!s || !d) return;
    const open = (rec: { p: Piece; x: number; y: number }) => rec.p.d.map(([lx, ly, dir]) => ({ x: rec.x + lx, y: rec.y + ly, dir })).filter((o) => this.frontier.some((f) => f.x === o.x && f.y === o.y));
    const src = open(s);
    const dst = open(d);
    if (!src.length || !dst.length) return;
    const dcx = d.x + d.p.w / 2;
    const dcy = d.y + d.p.h / 2;
    src.sort((a, b) => (a.x - dcx) ** 2 + (a.y - dcy) ** 2 - ((b.x - dcx) ** 2 + (b.y - dcy) ** 2));
    for (const a of src) {
      dst.sort((u, v) => (u.x - a.x) ** 2 + (u.y - a.y) ** 2 - ((v.x - a.x) ** 2 + (v.y - a.y) ** 2));
      for (const b of dst) if (this.routeBetween(a, b)) return;
    }
  }

  private routeBetween(s: Door, d: Door): boolean {
    const step = (o: Door): [number, number] => [o.x + (o.dir === 0 ? -2 : o.dir === 2 ? 2 : 0), o.y + (o.dir === 1 ? -2 : o.dir === 3 ? 2 : 0)];
    const [sx, sy] = step(s);
    const [dx, dy] = step(d);
    if (!this.blockFree(sx, sy) || !this.blockFree(dx, dy)) return false;
    // A BFS distance field from the destination's step-off over free 4 × 4 blocks, then down its gradient (N, S, W, E).
    const key = (x: number, y: number) => y * 65536 + x;
    const dist = new Map<number, number>([[key(dx, dy), 0]]);
    const q: [number, number][] = [[dx, dy]];
    for (let qi = 0; qi < q.length; qi++) {
      const [x, y] = q[qi];
      if (x === sx && y === sy) break;
      for (const [ox, oy] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
        const nx = x + ox;
        const ny = y + oy;
        if (dist.has(key(nx, ny)) || !this.blockFree(nx, ny)) continue;
        dist.set(key(nx, ny), dist.get(key(x, y))! + 1);
        q.push([nx, ny]);
      }
    }
    if (!dist.has(key(sx, sy))) return false;
    const path: [number, number][] = [[sx, sy]];
    for (let cur: [number, number] = [sx, sy], guard = 0; (cur[0] !== dx || cur[1] !== dy) && guard < 100000; guard++) {
      let best: [number, number] | null = null;
      let bd = dist.get(key(cur[0], cur[1]))!;
      for (const [ox, oy] of [[0, -4], [0, 4], [-4, 0], [4, 0]]) {
        const nd = dist.get(key(cur[0] + ox, cur[1] + oy));
        if (nd !== undefined && nd < bd) (bd = nd), (best = [cur[0] + ox, cur[1] + oy]);
      }
      if (!best) return false;
      cur = best;
      path.push(cur);
    }
    const ext: [number, number][] = [[s.x, s.y], ...path, [d.x, d.y]];
    const sideTo = (fx: number, fy: number, tx: number, ty: number) => (ty < fy ? 1 : ty > fy ? 3 : tx < fx ? 0 : 2);
    const req = path.map((_, k) => (1 << sideTo(ext[k + 1][0], ext[k + 1][1], ext[k][0], ext[k][1])) | (1 << sideTo(ext[k + 1][0], ext[k + 1][1], ext[k + 2][0], ext[k + 2][1])));
    // The variation pass (0x588ce1): now and then a side branch into free rock (K 32768, rate 0.25).
    const opt = req.map((r, k) => {
      this.varAccum += 0.25;
      if (this.varAccum * 32768 <= this.r15()) return 0;
      this.varAccum = 0;
      const sel = ((this.r15() & 3) + (this.r15() & 3)) >> 1;
      const [dir, bit] = [[0, 1], [1, 2], [3, 8], [2, 4]][sel] ?? [0, 1];
      if (r & bit) return 0;
      let [ox, oy] = ext[k + 1];
      if (dir === 0) ox -= 4;
      else if (dir === 1) oy -= 4;
      else if (dir === 2) ox += 4;
      else oy += 4;
      if (!this.blockFree(ox, oy)) return 0;
      if (this.frontier.some((f) => (f.x & ~3) === (ox & ~3) && (f.y & ~3) === (oy & ~3))) return 0;
      return bit;
    });
    if (!this.buckets) {
      this.buckets = new Map();
      for (const p of this.pool) {
        if (p.w !== 4 || p.h !== 4 || !p.d.length) continue;
        let m = 0;
        for (const [, , dir] of p.d) m |= 1 << dir;
        if (!this.buckets.has(m)) this.buckets.set(m, []);
        this.buckets.get(m)!.push(p);
      }
    }
    const pick = (mask: number) => {
      const b = this.buckets!.get(mask);
      return b?.length ? b[this.r15() % b.length] : null;
    };
    // Every other open door that opens into a block of the way is met there too: a composite's two pieces may open into
    // one block (the dragon mother's cave: its right door and the shaft piece's top door), and a way's piece that
    // left one of them open faced it with rock no closure could mate (it failed every generation, so the lava world's
    // story caves never grew). The piece's side facing the door: a door pointing left, right, up, down is met by a
    // right, left, bottom, top door (bits 4, 1, 8, 2).
    const facing = (bx: number, by: number) =>
      this.frontier.reduce((m, f) => {
        const [ox, oy] = f.dir === 0 ? [f.x - 4, f.y - 2] : f.dir === 2 ? [f.x, f.y - 2] : f.dir === 1 ? [f.x - 2, f.y - 4] : [f.x - 2, f.y];
        return ox === bx && oy === by ? m | (1 << ((f.dir + 2) & 3)) : m;
      }, 0);
    const picks: [number, number, Piece][] = [];
    for (let k = 0; k < path.length; k++) {
      const also = facing(path[k][0] - 2, path[k][1] - 2);
      const p = pick(req[k] | opt[k] | also) ?? pick(req[k] | also) ?? pick(req[k] | opt[k]) ?? (opt[k] ? pick(req[k]) : null);
      if (!p) return false;
      picks.push([path[k][0] - 2, path[k][1] - 2, p]);
    }
    for (const [ox, oy, p] of picks) {
      this.mergeEdges(p, ox, oy);
      for (let y = oy; y < oy + 4; y++) for (let x = ox; x < ox + 4; x++) this.grid[y * this.aw + x] = 2;
      this.filled += p.w * p.h;
      this.placedList.push({ p, x: ox, y: oy, flag: 2 });
    }
    return true;
  }

  // ---- the dead ends pruned (the engine) ----

  private prune() {
    if (!this.placedList.length) return;
    const saved = [...this.placedList];
    const grid = this.grid.slice();
    const filled = this.filled;
    for (let guard = 0; guard < 8192; guard++) {
      const i = this.placedList.findIndex(({ p, flag }) => flag === 0 && p.d.length === 1 && (p.w === 4 || p.h === 4) && !p.total);
      if (i < 0) return;
      if (!this.pruneChain(i)) {
        this.placedList = saved;
        this.grid = grid;
        this.filled = filled;
        return;
      }
    }
  }

  private pruneChain(start: number): boolean {
    let cur = start;
    let door = 0;
    for (let guard = 0; guard < 8192; guard++) {
      const c = this.placedList[cur];
      if (door >= c.p.d.length) return false;
      const [lx, ly, ddir] = c.p.d[door];
      const wx = c.x + lx;
      const wy = c.y + ly;
      this.remove(cur);
      let found = -1;
      let nd = 0;
      for (let i = 0; i < this.placedList.length && found < 0; i++) {
        const r = this.placedList[i];
        const k = r.p.d.findIndex(([x, y]) => r.x + x === wx && r.y + y === wy);
        if (k >= 0) (found = i), (nd = k);
      }
      if (found < 0) return false;
      const n = this.placedList[found];
      if (n.flag !== 0 || n.p.total) return this.stubCap(wx, wy, ddir);
      if (n.p.d.length > 2) {
        const reduced = n.p.d.filter((_, k) => k !== nd);
        const variant = this.pool.find((p) => p.d.length === reduced.length && reduced.every(([x, y]) => p.d.some(([px, py]) => px === x && py === y)));
        if (!variant) return this.stubCap(wx, wy, ddir);
        if (!this.remove(found)) return false;
        return this.tryPlace(variant, n.x, n.y, 0, 1, true);
      }
      cur = found;
      door = nd === 0 ? 1 : 0;
    }
    return true;
  }

  private remove(i: number): boolean {
    const r = this.placedList[i];
    if (!r || r.x < 0 || r.y < 0 || r.x + r.p.w > this.aw || r.y + r.p.h > this.ah) return false;
    for (let y = r.y; y < r.y + r.p.h; y++) for (let x = r.x; x < r.x + r.p.w; x++) this.grid[y * this.aw + x] = 0;
    this.placedList.splice(i, 1);
    return true;
  }

  private stubCap(wx: number, wy: number, ddir: number): boolean {
    const caps = this.pool.filter((p) => p.w === 4 && p.h === 4 && p.d.length === 1 && p.d[0][2] === ddir);
    if (!caps.length) return false;
    const cap = caps[this.r15() % caps.length];
    return this.tryPlace(cap, wx - cap.d[0][0], wy - cap.d[0][1], 0, 1, true);
  }
}
