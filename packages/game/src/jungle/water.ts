// Water as the original's CFluid (its laws and numbers from the engine, as Diggles-Unity's Docs/FLUID_SYSTEM_RE.md and
// WATER_PHASE1_RE.md §4 read them; the code here is our own): one fill value per tile (a share of the tile's capacity), sources and drains placed by the templates (Wasser,
// Wasserabsaug, WasserTrans), stoppers (WasserstopperH/V), and one flow pass a tick (10 Hz): each active tile owns its
// north and west boundary, the snapshot's pressure difference times the aperture and the medium's relaxation, plus the
// aged directional work, moves water between the two (clamped to what they hold); a sparse double-buffered work list
// keeps only the moving tiles active. Our tiles are the original's blocks' cells: an open tile has an open block's
// descriptor (BlockDB2 block 59: capacity 960, bounds 8/0, apertures 120/120), rock none.
import { TILE } from "../world/level.ts";
import { isDoor } from "./data.ts";
import type { State } from "./state.ts";

/** Diggles.exe's constants (the engine: 00577b20..005789b0, 005791a0, 0057a1c0). */
export const FLUID = {
  /** Source units (Tcl -vpf, -volume) to native volume. */
  unit: 128,
  fillCutoff: 0.001,
  activity: 0.004,
  wake: 0.05,
  /** Water's relaxation and momentum; its capacity and aperture floors. */
  relax: 1.5,
  momentum: 0.5,
  minCapacity: 32,
  minAperture: 8,
  /** An open tile's descriptor (block 59). */
  open: { capacity: 960, lower: 0, upper: 8, vertical: 120, horizontal: 120 },
  empty: 0.00001,
  /** A gnome's air under water (zwerg.tcl MAX_AIR_UNDERWATER, seconds), then hit points lost a second. */
  air: 15,
  drown: 0.025,
  /** A second with the mouth under sulphur (z_events.tcl: add_attrib atr_Hitpoints -0.02). */
  sulphur: 0.02,
  /** A second with the feet in lava (z_events.tcl evt_zwerg_attribupdate: get_ftype > 2, add_attrib atr_Hitpoints -0.05). */
  lava: 0.05,
};

/**
 * The engine's media (CFluid; docs/engine-re.md "The later worlds"): 1 water, 2 sulphur, 3 lava, 4 the lava world's
 * "lavawater" (what its pumps and stoppers pour, Lavawelt.tcl `-type lavawater`). They flow alike but for their
 * relaxation and momentum (water 1.5 / 0.5, sulphur 1.4 / 0.3, lava 1.3 / 0.125; their capacity and aperture floors,
 * 32 / 8 and 128 / 16, are under our open tile's 960 / 120). Lava-water's own constants weren't read: ours are lava's,
 * and it burns as lava does (z_events.tcl: get_ftype > 2).
 */
export type Medium = 1 | 2 | 3 | 4;
export const MEDIA: Record<Medium, { relax: number; momentum: number }> = {
  1: { relax: 1.5, momentum: 0.5 },
  2: { relax: 1.4, momentum: 0.3 },
  3: { relax: 1.3, momentum: 0.125 },
  4: { relax: 1.3, momentum: 0.125 },
};
/** set_fsource's `-type` (wasser.tcl, Lavawelt.tcl): its medium. */
export const MEDIUM_OF: Record<string, Medium> = { water: 1, sulfur: 2, lava: 3, lavawater: 4 };

/** A source or a drain (set_fsource): its tile, and per tick volume (vpf, units), a remaining budget, a pinned fill. */
export interface FluidSource {
  at: number;
  /** Units a tick (Tcl -vpf; negative drains); null: none. */
  vpf: number | null;
  /** What it may still add or take (Tcl -volume, units/128); null: endless. */
  volume: number | null;
  /** A fill it holds its tile at (Tcl -height); null: none. */
  height: number | null;
  /** A pipe's ends (WasserTrans): "in" watches the water two tiles under it and feeds its "out" (target: its index). */
  trans?: "in" | "out";
  target?: number;
  /** A colony's drain (wasser.tcl Abfluss): the building it is, gone with it. */
  building?: number;
  /** What it pours, if not water (wasser.tcl Sulfur: 2, Lava: 3; Lavawelt.tcl's pumps and stoppers: 4). */
  medium?: Medium;
  /** (A save from before the media: it pours sulphur.) */
  sulfur?: true;
  /** A lava pump's or stopper's (Lavawelt.tcl LavaPumpeK, LavaStopperK): the riddle's own, which lava.ts moves. */
  pump?: number;
  /** Fenris's bath's (Lavawelt.tcl Fenris_Wanne): its fill or its drain, which fenris.ts moves. */
  tub?: true;
  /** An "out" end's own vpf (its template's), what the water arriving at its "in" sets it to for a second. */
  base?: number;
  until?: number;
}

/** A barrier (set_fstopper): a rect in tiles; horizontal ones stop up-down flow, vertical ones sideways. */
export interface FluidStopper {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  perm: number;
  /** A lava pump's (Lavawelt.tcl LavaStopperK): moved with its level by lava.ts. */
  pump?: number;
  /** Fenris's bath's (Fenris_Wanne set_fstopper {-15 0} {5 0}). */
  tub?: true;
}

export interface Water {
  /** Fill per wet tile (tile index → share of its capacity). */
  cells: Record<number, number>;
  /** Directional work per tile: [previous x, current x, previous y, current y]. */
  work: Record<number, [number, number, number, number]>;
  /** Tiles to flow next tick. */
  active: number[];
  sources: FluidSource[];
  stoppers: FluidStopper[];
  /** The sunken ship's drains, asleep until its pump runs (wasser.tcl WasserabsaugTitanic: `start` gives each its
   * `set_fsource -vpf -1.0 -pos {0 -0.01 0}`): their tiles. */
  idle?: number[];
  /** The wet tiles that hold something else than water (set_fsource -type: sulphur 2, lava 3, lava-water 4): what a
   * source pours, carried along as it flows. */
  media?: Record<number, 2 | 3 | 4>;
  /** (A save from before the media: the tiles of sulphur.) */
  sulfur?: Record<number, 1>;
}

/** A save's water from before the media: its sulphur tiles and springs as medium 2. */
export function upgradeWater(w: Water) {
  if (w.sulfur) {
    for (const k of Object.keys(w.sulfur)) (w.media ??= {})[Number(k)] = 2;
    delete w.sulfur;
  }
  for (const src of w.sources) if (src.sulfur) (src.medium = 2), delete src.sulfur;
}

export const newWater = (): Water => ({ cells: {}, work: {}, active: [], sources: [], stoppers: [] });

const open = (s: State, x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h && s.tiles[y * s.w + x] === TILE.OPEN;

export function fillAt(s: State, x: number, y: number): number {
  if (!s.water || x < 0 || y < 0 || x >= s.w || y >= s.h) return 0;
  return s.water.cells[y * s.w + x] ?? 0;
}

/** The medium in a tile (get_ftype: 1 water, 2 sulphur, 3 lava, 4 lava-water); 0 dry. */
export function mediumAt(s: State, x: number, y: number): Medium | 0 {
  const w = s.water;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!w || tx < 0 || ty < 0 || tx >= s.w || ty >= s.h) return 0;
  const i = ty * s.w + tx;
  if (!((w.cells[i] ?? 0) > FLUID.empty)) return 0;
  return w.media?.[i] ?? (w.sulfur?.[i] ? 2 : 1);
}
/** Whether the fluid in a tile is sulphur (get_ftype 2). */
export const sulphurAt = (s: State, x: number, y: number) => mediumAt(s, x, y) === 2;
/** Whether it is lava (get_ftype > 2: lava, or the riddle's lava-water). */
export const lavaAt = (s: State, x: number, y: number) => mediumAt(s, x, y) > 2;

/** isunderwater: a point (tiles; y down) is under the surface of its tile's water ((1 - frac y) · 8 < the filled span). */
export function underwater(s: State, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const fill = fillAt(s, tx, ty);
  if (fill <= FLUID.empty || !open(s, tx, ty)) return false;
  const { lower, upper } = FLUID.open;
  return (1 - (y - ty)) * 8 < (upper - lower) * fill + (8 - upper);
}

const surface = (fill: number, rowOffset: number) => (FLUID.open.upper - FLUID.open.lower) * fill + (8 + rowOffset - FLUID.open.upper);
const pressure = (h: number) => (h > 8 ? (h - 8) * 8 + 8 : h);

/**
 * How much a boundary between two neighbouring tiles lets through: every stopper lying across it (a flat one across an
 * up-down boundary, an upright one across a sideways one) multiplies its permeability in, the product rounded to the
 * engine's fifteenths of obstruction.
 */
function permeability(stoppers: FluidStopper[], x0: number, y0: number, x1: number, y1: number): number {
  const upDown = x0 === x1;
  // The boundary as a point: where along it the flow crosses, and the line it lies on.
  const along = upDown ? x0 + 0.5 : y0 + 0.5;
  const line = upDown ? Math.max(y0, y1) : Math.max(x0, x1);
  const within = (v: number, a: number, b: number) => v >= Math.min(a, b) && v <= Math.max(a, b);
  const steps = (open: number) => 1 - Math.floor((1 - open) * 15) / 15;
  let open = 1;
  for (const st of stoppers) {
    const flat = Math.abs(st.x1 - st.x0) > Math.abs(st.y1 - st.y0);
    if (flat !== upDown) continue;
    const across = upDown ? within(along, st.x0, st.x1) && within(line, st.y0, st.y1) : within(along, st.y0, st.y1) && within(line, st.x0, st.x1);
    if (!across) continue;
    open = steps(open * st.perm);
    if (open <= 0) return 0;
  }
  return open;
}

function setCell(w: Water, i: number, fill: number): boolean {
  if (fill <= FLUID.empty) {
    if (!(i in w.cells)) return false;
    delete w.cells[i];
    if (w.media) delete w.media[i];
    return true;
  }
  if (w.cells[i] === fill) return false;
  w.cells[i] = fill;
  return true;
}

/** A tile's work: [x before, x now, y before, y now], the volume its west and north boundaries moved. */
type Work = [number, number, number, number];
const workOf = (w: Water, i: number): Work => (w.work[i] ??= [0, 0, 0, 0]);

/** The tile capacity the flow works in (an open tile's, never under the floor). */
const CAP = Math.max(FLUID.open.capacity, FLUID.minCapacity);

/**
 * The volume a boundary moves this tick, from the neighbour (north or west) into the tile, by the engine's law: the
 * pressure the snapshot's surfaces give, over 64, through the opening (its aperture times what the stoppers let
 * through, at least the floor), times the medium's relaxation; plus the boundary's momentum. Never more than the giver
 * holds or the taker can give back.
 */
function flowAcross(open: number, vertical: boolean, here: number, there: number, held: [number, number], medium: { relax: number; momentum: number }, momentum: number): number {
  const opening = Math.floor((vertical ? FLUID.open.vertical : FLUID.open.horizontal) * Math.min(1, Math.max(0, open)));
  if (opening === 0) return 0;
  const head = pressure(surface(there, vertical ? 8 : 0)) - pressure(surface(here, 0));
  const v = (head / 64) * Math.max(opening, FLUID.minAperture) * medium.relax + momentum * medium.momentum;
  return Math.min(Math.max(v, -Math.max(held[0], 0)), Math.max(held[1], 0));
}

/** One boundary of a tile with its north or west neighbour: the flow worked out and the two tiles' fills set. */
function boundary(s: State, w: Water, stops: FluidStopper[], snap: Map<number, number>, x: number, y: number, nx: number, ny: number, momentum: number): number {
  if (!open(s, x, y) || !open(s, nx, ny)) return 0;
  const i = y * s.w + x;
  const n = ny * s.w + nx;
  const held: [number, number] = [(w.cells[i] ?? 0) * CAP, (w.cells[n] ?? 0) * CAP];
  // The wet side's medium decides (this tile's where both are wet).
  const kind = (held[0] > 0 ? w.media?.[i] : held[1] > 0 ? w.media?.[n] : undefined) ?? 1;
  const moved = flowAcross(permeability(stops, x, y, nx, ny), nx === x, snap.get(i) ?? 0, snap.get(n) ?? 0, held, MEDIA[kind], momentum);
  if (Math.abs(moved) <= FLUID.empty) return 0;
  const fill = (v: number) => (v / CAP < FLUID.fillCutoff ? 0 : v / CAP);
  const mine = fill(held[0] + moved);
  const theirs = fill(held[1] - moved);
  // What flows into a dry tile takes its medium along.
  if (w.media) {
    if (held[0] <= 0 && mine > 0 && w.media[n]) w.media[i] = w.media[n];
    if (held[1] <= 0 && theirs > 0 && w.media[i]) w.media[n] = w.media[i];
  }
  setCell(w, i, mine);
  setCell(w, n, theirs);
  return moved;
}

/** The open tiles right over a tile, up to the first rock (how high a column of fluid can stand over it). */
function column(s: State, x: number, y: number): number {
  let n = 0;
  while (open(s, x, y - n - 1)) n++;
  return n;
}

/** The sources' tick (0057a1c0): a pinned fill, else per tick volume, within the budget; a changed tile wakes. */
function applySources(s: State, w: Water, wake: Set<number>): boolean {
  let changed = false;
  const cap = FLUID.open.capacity;
  for (const src of w.sources) {
    const x = src.at % s.w;
    const y = Math.floor(src.at / s.w);
    // A pipe's in-end: what reaches two tiles under it is fed to its out-end for a second (WasserTrans idle, out_fill).
    if (src.trans === "in") {
      if (s.tick % 5 === 0 && src.target !== undefined) {
        // (A tile's fill as the original reads it: at most full.)
        const f = Math.min(1, w.cells[src.at] ?? 0);
        const out = w.sources[src.target];
        if (f > 0 && out) (out.vpf = f * (out.base ?? 0)), (out.until = s.tick + 10);
      }
      continue;
    }
    if (src.trans === "out" && src.until !== undefined && s.tick >= src.until) (src.vpf = 0), (src.until = undefined);
    if (!open(s, x, y) || (src.volume !== null && src.volume <= 0)) continue;
    const old = (w.cells[src.at] ?? 0) * cap;
    let amount = old;
    if (src.height !== null) amount = Math.max(src.height, 0) * cap;
    else if (src.vpf !== null) amount = Math.max(old + src.vpf * FLUID.unit, 0);
    else continue;
    if (src.volume !== null) {
      const d = amount - old;
      amount = old + Math.sign(d) * Math.min(Math.abs(d), src.volume * FLUID.unit);
    }
    // A spring no longer pours into a tile already twice full (ours: the original's partly open blocks around a
    // closed hollow let it seep away; our tiles are open or rock, so an endless spring would fill without bound). A
    // lava pump is no such spring: it stops itself at its level (LavaPumpeK update), and its fluid must stand as high
    // as the column needs to rise up its shaft (a column n rows high is n times full at its foot: the pressure), so
    // capped at twice it never got past the row over it and the cathedral's shafts never filled. Its bound is its
    // shaft's top: a shaft closed under its level fills to the top and no further.
    const most = src.pump === undefined ? 2 : column(s, x, y) + 1;
    if (amount > old && amount > most * cap) amount = Math.max(old, most * cap);
    if (!setCell(w, src.at, amount / cap)) continue;
    // (What it pours into its tile is its medium: the riddle's lava-water into the pipe's lava, a spring's water.)
    const med = src.medium ?? (src.sulfur ? 2 : 1);
    if (amount > old && amount > 0) {
      if (med > 1) (w.media ??= {})[src.at] = med as 2 | 3 | 4;
      else if (w.media && !old) delete w.media[src.at];
    }
    if (src.volume !== null) src.volume = Math.max(0, src.volume - Math.abs(amount - old) / FLUID.unit);
    workOf(w, src.at)[3] = FLUID.wake;
    wake.add(src.at);
    changed = true;
  }
  return changed;
}

/** One tick of the water (CFluid::Tick: sources, one snapshot-driven flow pass over the active tiles, the next list). */
export function waterTick(s: State): boolean {
  const w = s.water;
  if (!w) return false;
  if (w.sulfur) upgradeWater(w);
  const wake = new Set<number>();
  // Water in rock (a template stamped over it) is gone.
  let changed = false;
  for (const k of Object.keys(w.cells)) {
    const i = Number(k);
    if (s.tiles[i] !== TILE.OPEN) (delete w.cells[i]), (changed = true);
  }
  changed = applySources(s, w, wake) || changed;
  // A shut door holds water as its stopper (doors.tcl: set_fstopper {0 -2} {0 1} 0 when shut, rem_fstopper open).
  const stops = [...w.stoppers];
  for (const d of s.doors ?? []) {
    if (d.open || !/^Tuer_/.test(d.cls)) continue;
    const bx = Math.floor((d.at % s.w) + d.dx + 0.5);
    const by = Math.floor(d.at / s.w);
    stops.push({ x0: bx, y0: by - 2, x1: bx, y1: by + 1, perm: 0 });
  }
  // A door the clan built holds it too, open or shut (tueren.tcl: set_fstopper {0 -2} {0 1} 0 in its obj_init and
  // never taken away).
  for (const b of s.buildings ?? []) if (isDoor(b.kind) && b.built) stops.push({ x0: b.x + 1, y0: b.y - 2, x1: b.x + 1, y1: b.y + 1, perm: 0 });
  // Water at rest wakes where the world changed round it: a tile dug open under or beside it, a door opened, a stamp
  // or a building gone (2026-11-19 21:53 "Water not flowing down the open shaft": the work list held only moving
  // tiles, and nothing that opens rock told the water). The original's dig and door calls wake the fluid cells they
  // touch; ours looks instead, twice a second, for still water with an open way down or a lower neighbour, so every
  // way of changing the world is covered, whoever changes it.
  if (s.tick % 5 === 0) w.active.push(...restless(s, w, stops));
  const active = [...new Set(w.active)].sort((a, b) => a - b);
  const snap = snapshot(s, w, active);
  for (const i of active) {
    const x = i % s.w;
    const y = Math.floor(i / s.w);
    const work = workOf(w, i);
    // A boundary's momentum: its own work of the tick before and the work its neighbour's matching boundary did.
    const fromNorth = y > 0 ? boundary(s, w, stops, snap, x, y, x, y - 1, work[2] + (w.work[i - s.w]?.[2] ?? 0)) : 0;
    const fromWest = x > 0 ? boundary(s, w, stops, snap, x, y, x - 1, y, work[0] + (w.work[i - 1]?.[0] ?? 0)) : 0;
    if (fromNorth || fromWest) changed = true;
    work[1] = fromWest;
    // A source's tile keeps its wake on top of what moved.
    work[3] = fromNorth + (wake.has(i) ? FLUID.wake : 0);
  }
  w.active = stillMoving(s, w, active, wake);
  // Work is kept only for the tiles still moving.
  const moving = new Set(w.active);
  for (const k of Object.keys(w.work)) if (!moving.has(Number(k))) delete w.work[Number(k)];
  return changed;
}

/**
 * The fills the flow reads, taken before anything moves (the engine keeps two buffers): each active tile's and its
 * north and west neighbours'. Each tile's work ages a tick (now becomes before; the sideways now starts at nothing).
 */
function snapshot(s: State, w: Water, active: number[]): Map<number, number> {
  const snap = new Map<number, number>();
  for (const i of active) {
    const work = workOf(w, i);
    for (const k of [i, i - 1, i - s.w]) snap.set(k, w.cells[k] ?? 0);
    work[0] = work[1];
    work[2] = work[3];
    work[1] = 0;
  }
  return snap;
}

/**
 * The tiles for the next tick: round a boundary that moved more than the activity floor with water on either side,
 * the tile, its east and south neighbours and the neighbour across it; round every tile a source changed, the tile
 * and its east and south neighbours.
 */
function stillMoving(s: State, w: Water, active: number[], wake: Set<number>): number[] {
  const next = new Set<number>();
  const add = (...is: number[]) => is.forEach((i) => i >= 0 && i < s.tiles.length && next.add(i));
  const wet = (j: number) => (w.cells[j] ?? 0) !== 0;
  for (const i of active) {
    const work = w.work[i];
    if (!work) continue;
    const down = Math.abs(work[3]) > FLUID.activity && (wet(i) || wet(i - s.w));
    const side = Math.abs(work[1]) > FLUID.activity && (wet(i) || wet(i - 1));
    if (down || side) add(i, i + 1, i + s.w);
    if (side) add(i - 1);
    if (down) add(i - s.w);
  }
  for (const i of wake) add(i, i + 1, i + s.w);
  return [...next];
}

/**
 * Still water that would move: a wet tile off the work list with an open, unstopped neighbour below that isn't full,
 * or one beside it a tenth of a tile lower (water at rest has neither: below it is rock or full water, beside it the
 * same level, or a stopper between). It and that neighbour, to go on the work list.
 */
function restless(s: State, w: Water, stops: FluidStopper[]): number[] {
  const busy = new Set(w.active);
  const out: number[] = [];
  for (const k of Object.keys(w.cells)) {
    const i = Number(k);
    if (busy.has(i)) continue;
    const fill = w.cells[i];
    const x = i % s.w;
    const y = Math.floor(i / s.w);
    const near: [number, number, number][] = [
      [x, y + 1, 0.95],
      [x - 1, y, fill - 0.1],
      [x + 1, y, fill - 0.1],
    ];
    for (const [nx, ny, under] of near) {
      if (!open(s, nx, ny) || (w.cells[ny * s.w + nx] ?? 0) >= under || permeability(stops, x, y, nx, ny) <= 0) continue;
      out.push(i, ny * s.w + nx);
      break;
    }
  }
  return out;
}

/** The sunken ship's pump runs (TitanicPumpe p_activate: every WasserabsaugTitanic `start -1`): its drains wake. */
export function wakeDrains(s: State) {
  const w = s.water;
  if (!w?.idle?.length) return;
  for (const i of w.idle) w.sources.push({ at: i, vpf: -1, volume: null, height: null });
  // (What stands still is looked at again: the water over a drain starts to move.)
  for (const k of Object.keys(w.cells)) if (!w.active.includes(Number(k))) w.active.push(Number(k));
  delete w.idle;
}

/**
 * The drains a colony set into its floors (wasser.tcl Abfluss obj_init: `set_fsource this -vpf -1.0 -pos {0 -0.01 0}`,
 * the tile it lies in): one for every drain standing, gone when it is packed or pulled down.
 */
export function syncDrains(s: State, standing: { id: number; at: number }[]): void {
  const w = s.water;
  if (!standing.length && !w?.sources.some((f) => f.building !== undefined)) return;
  const water = w ?? (s.water = newWater());
  for (let k = water.sources.length - 1; k >= 0; k--) {
    const b = water.sources[k].building;
    if (b === undefined || standing.some((d) => d.id === b)) continue;
    water.sources.splice(k, 1);
    // (A pipe's end names its other end by its place in the list.)
    for (const f of water.sources) if (f.target !== undefined && f.target > k) f.target--;
  }
  for (const d of standing) {
    if (water.sources.some((f) => f.building === d.id)) continue;
    water.sources.push({ at: d.at, vpf: -1, volume: null, height: null, building: d.id });
    // (What stands still is looked at again: the water over a new drain starts to move.)
    for (const k of Object.keys(water.cells)) if (!water.active.includes(Number(k))) water.active.push(Number(k));
  }
}

/** A new source for a template's water object (wasser.tcl: Wasser, Wasserabsaug, GulliSuper, WasserTrans). */
export function addSource(s: State, cls: string, x: number, y: number, info: { vpf?: number; volume?: number; height?: number; wtype?: string }): void {
  const w = (s.water ??= newWater());
  const num = (v: number | undefined) => (v === undefined || v === -10000 ? null : v);
  // -pos {0 -1 0}: a tile over the object (a drain's {0 -0.2 0}: its own).
  const at = (dy: number) => {
    const tx = Math.floor(x);
    const ty = Math.floor(y + dy);
    return tx >= 0 && ty >= 0 && tx < s.w && ty < s.h ? ty * s.w + tx : -1;
  };
  if (cls === "WasserabsaugTitanic") {
    const i = at(-0.01);
    if (i >= 0) (w.idle ??= []).push(i);
  } else if (cls === "Sulfur" || cls === "Lava") {
    // wasser.tcl Sulfur, Lava: `set_fsource this -pos {0 -1 0} -type sulfur|lava` with the editor's vpf, volume and
    // height.
    const i = at(-1);
    if (i >= 0) w.sources.push({ at: i, vpf: num(info.vpf), volume: num(info.volume), height: num(info.height), medium: cls === "Lava" ? 3 : 2 });
  } else if (cls === "Wasser") {
    // A spring set on the line between two tiles (the voodoo village's fish basin, urw_unq_vodo_002_a: x 26.5) whose
    // tile is rock to us pours into the open tile beside it, as the pipe's end below; in rock it never poured and
    // the basin's fish swam in the air (2026-11-12).
    const at0 = at(-1);
    const i = at0 >= 0 && s.tiles[at0] !== TILE.OPEN ? ([at0 - 1, at0 + 1].find((k) => k >= 0 && s.tiles[k] === TILE.OPEN) ?? at0) : at0;
    if (i >= 0) w.sources.push({ at: i, vpf: num(info.vpf), volume: num(info.volume), height: num(info.height) });
  } else if (cls === "Wasserabsaug" || cls === "GulliSuper") {
    const i = at(-0.2);
    if (i >= 0) w.sources.push({ at: i, vpf: info.vpf ? info.vpf : -9999, volume: null, height: null });
  } else if (cls === "WasserTrans") {
    const i = at(-1);
    if (i < 0) return;
    if (info.wtype === "out") w.sources.push({ at: i, vpf: 0, volume: num(info.volume), height: null, trans: "out", base: num(info.vpf) ?? 0 });
    else {
      // It watches the water two tiles over it (pos + {0 -2 0}: y runs down) and feeds that to its out-end; where that
      // point's block is rock to us (the original's partly open edge blocks hold water), the open tile beside it.
      const watch = at(-2);
      const near = [watch, watch + 1, watch - 1].find((k) => k >= 0 && s.tiles[k] === TILE.OPEN) ?? watch;
      w.sources.push({ at: near >= 0 ? near : i, vpf: null, volume: null, height: null, trans: "in" });
      // Its stopper ({-3 0} {3 1}, permeability 0): nothing flows down past it but through the pipe.
      w.stoppers.push({ x0: Math.floor(x + 0.5) - 3, y0: Math.floor(y), x1: Math.floor(x + 0.5) + 3, y1: Math.floor(y) + 1, perm: 0 });
    }
    // In-ends find their out-end within 30 (obj_query -class WasserTrans -limit 1 -range 30).
    for (const src of w.sources) {
      if (src.trans !== "in" || src.target !== undefined) continue;
      const k = w.sources.findIndex((o) => o.trans === "out" && Math.hypot((o.at % s.w) - (src.at % s.w), Math.floor(o.at / s.w) - Math.floor(src.at / s.w)) <= 30);
      if (k >= 0) src.target = k;
    }
  } else if (cls === "WasserstopperH" || cls === "WasserstopperV") {
    const bx = Math.floor(x + 0.5);
    const by = Math.floor(y);
    w.stoppers.push(cls === "WasserstopperH" ? { x0: bx - 3, y0: by, x1: bx + 3, y1: by + 1, perm: 0 } : { x0: bx, y0: by - 2, x1: bx, y1: by + 1, perm: 0 });
  }
}
