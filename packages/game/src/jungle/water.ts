// Water as the original's CFluid (Diggles-Unity Docs/FLUID_SYSTEM_RE.md, WATER_PHASE1_RE.md §4 and its FluidSystem.cs
// port): one fill value per tile (a share of the tile's capacity), sources and drains placed by the templates (Wasser,
// Wasserabsaug, WasserTrans), stoppers (WasserstopperH/V), and one flow pass a tick (10 Hz): each active tile owns its
// north and west boundary, the snapshot's pressure difference times the aperture and the medium's relaxation, plus the
// aged directional work, moves water between the two (clamped to what they hold); a sparse double-buffered work list
// keeps only the moving tiles active. Our tiles are the original's blocks' cells: an open tile has an open block's
// descriptor (BlockDB2 block 59: capacity 960, bounds 8/0, apertures 120/120), rock none.
import { TILE } from "../world/level.ts";
import { isDoor } from "./data.ts";
import type { State } from "./state.ts";

/** Diggles.exe's constants (FluidSystem.cs: 00577b20..005789b0, 005791a0, 0057a1c0). */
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

/** The stoppers' permeability between two neighbouring tiles (re-quantized to the native nibble, multiplied in order). */
function permeability(stoppers: FluidStopper[], x0: number, y0: number, x1: number, y1: number): number {
  let result = 1;
  for (const st of stoppers) {
    const horizontal = Math.abs(st.x1 - st.x0) > Math.abs(st.y1 - st.y0);
    const vertical = x0 === x1;
    if (horizontal !== vertical) continue;
    if (vertical) {
      const b = Math.max(y0, y1);
      const sx = x0 + 0.5;
      if (sx < Math.min(st.x0, st.x1) || sx > Math.max(st.x0, st.x1) || b < Math.min(st.y0, st.y1) || b > Math.max(st.y0, st.y1)) continue;
    } else {
      const b = Math.max(x0, x1);
      const sy = y0 + 0.5;
      if (sy < Math.min(st.y0, st.y1) || sy > Math.max(st.y0, st.y1) || b < Math.min(st.x0, st.x1) || b > Math.max(st.x0, st.x1)) continue;
    }
    result *= st.perm;
    result = 1 - Math.floor((1 - result) * 15) / 15;
    if (result <= 0) return 0;
  }
  return result;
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

const workOf = (w: Water, i: number) => (w.work[i] ??= [0, 0, 0, 0]);

/**
 * One boundary: from the north (vertical) or west neighbour into the current tile, by the snapshot's pressures; the
 * volume moved, which is the boundary's work for the next tick (its momentum term: flow goes on, decaying, once the
 * pressures even out).
 */
function transfer(s: State, w: Water, stops: FluidStopper[], snap: Map<number, number>, cx: number, cy: number, nx: number, ny: number, vertical: boolean, momentum: number): number {
  if (!open(s, cx, cy) || !open(s, nx, ny)) return 0;
  const ci = cy * s.w + cx;
  const ni = ny * s.w + nx;
  const cap = Math.max(FLUID.open.capacity, FLUID.minCapacity);
  const cur = (w.cells[ci] ?? 0) * cap;
  const nb = (w.cells[ni] ?? 0) * cap;
  const aperture = Math.floor((vertical ? FLUID.open.vertical : FLUID.open.horizontal) * Math.min(1, Math.max(0, permeability(stops, cx, cy, nx, ny))));
  if (aperture === 0) return 0;
  const a = Math.max(aperture, FLUID.minAperture);
  // The medium's constants: the wet one's (what flows into a dry tile), the current tile's where both are wet.
  const M = MEDIA[(cur > 0 ? w.media?.[ci] : nb > 0 ? w.media?.[ni] : undefined) ?? 1];
  let t = (pressure(surface(snap.get(ni) ?? 0, vertical ? 8 : 0)) - pressure(surface(snap.get(ci) ?? 0, 0))) * 0.125 * 0.125 * a * M.relax + momentum * M.momentum;
  t = Math.min(Math.max(t, -Math.max(cur, 0)), Math.max(nb, 0));
  if (Math.abs(t) <= FLUID.empty) return 0;
  let nc = (cur + t) / cap;
  let nn = (nb - t) / cap;
  if (nc < FLUID.fillCutoff) nc = 0;
  if (nn < FLUID.fillCutoff) nn = 0;
  // The medium goes with what flows into a dry tile.
  if (w.media) {
    if (cur <= 0 && nc > 0 && w.media[ni]) w.media[ci] = w.media[ni];
    if (nb <= 0 && nn > 0 && w.media[ci]) w.media[ni] = w.media[ci];
  }
  setCell(w, ci, nc);
  setCell(w, ni, nn);
  return t;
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
  // Sorted by row, then column; each snapshot taken before any moves (the native's dual fill buffers).
  const active = [...new Set(w.active)].sort((a, b) => a - b);
  const snap = new Map<number, number>();
  for (const i of active) {
    const st = workOf(w, i);
    snap.set(i, w.cells[i] ?? 0);
    snap.set(i - 1, w.cells[i - 1] ?? 0);
    snap.set(i - s.w, w.cells[i - s.w] ?? 0);
    st[0] = st[1];
    st[2] = st[3];
    st[1] = 0;
  }
  for (const i of active) {
    const x = i % s.w;
    const y = Math.floor(i / s.w);
    const st = workOf(w, i);
    const mx = st[0] + (w.work[i - 1]?.[0] ?? 0);
    const my = st[2] + (y > 0 ? (w.work[i - s.w]?.[2] ?? 0) : 0);
    const ty = y > 0 ? transfer(s, w, stops, snap, x, y, x, y - 1, true, my) : 0;
    const tx = x > 0 ? transfer(s, w, stops, snap, x, y, x - 1, y, false, mx) : 0;
    if (ty || tx) changed = true;
    // A source keeps its tile's wake (0.05) on top of what moved.
    st[1] = tx;
    st[3] = ty + (wake.has(i) ? FLUID.wake : 0);
  }
  // The next list: work left with water on either side, and every tile a source changed.
  const next = new Set<number>();
  const add = (i: number) => i >= 0 && i < s.tiles.length && next.add(i);
  for (const i of active) {
    const st = w.work[i];
    if (!st) continue;
    const wet = (j: number) => (w.cells[j] ?? 0) !== 0;
    const v = Math.abs(st[3]) > FLUID.activity && (wet(i) || wet(i - s.w));
    const h = Math.abs(st[1]) > FLUID.activity && (wet(i) || wet(i - 1));
    if (v || h) add(i), add(i + 1), add(i + s.w);
    if (h) add(i - 1);
    if (v) add(i - s.w);
  }
  for (const i of wake) add(i), add(i + 1), add(i + s.w);
  w.active = [...next];
  // Work kept only for the tiles still moving.
  for (const k of Object.keys(w.work)) if (!next.has(Number(k))) delete w.work[Number(k)];
  return changed;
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
