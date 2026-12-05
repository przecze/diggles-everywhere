// The lava world's machinery (Lavawelt.tcl): the flamethrowers that roast who passes them, the lava doors a gnome
// opens by hand, the cathedral's lava riddle (LavaControlerK: the lava in four shafts pumped up and down by four
// coupled buttons, an arrow over each, a valve that ends it) and the anvil's lava (its pump, its valve). The lava
// itself flows as water.ts's media 3 and 4 (the riddle's pumps pour "lavawater"); who stands in it burns (rules.ts).
//
// The scripts' methods read their object's variables without `global` (switcher.tcl get_status, druecken; a door's
// bound switch evaluates `$var1`), so LavaControlerK's `global diabled` slip is harmless there: its press reads its
// `disabled` all the same, and LavaPumpeK set_height's `height_change` is the pump's own.
import { TICKS_PER_S } from "./data.ts";
import { type Hall, type Thing, hallTick, journeyCheck, placeHallThing } from "./fenris.ts";
import { anvilSpot } from "./lavastory.ts";
import { storyFog } from "./fog.ts";
import { type Door, type Event, type Gnome, type State, type Switch, burn } from "./state.ts";
import { type FluidSource, type FluidStopper, newWater, underwater } from "./water.ts";

export const LAVA = {
  /** FlammenwerferK: flames 2 to its side and 1.2 down from its nozzle (flamingbox; the depth ±3 not ours), each
   * second 0.015 off who is in them and it burns; quenched while fluid stands a tile to its left (lava_checkpos:
   * pos + {-1 0 0}, for either side). Its times on and off, -1 for ever (activetime, pausetime). */
  flame: { reach: 2, down: 1.2, hurt: 0.015, check: -1 },
  /** Tuer_LavaK: the gnome goes to 0.7 beside it, on its own side, and works it within 1.5 (oeffnen_overload); with
   * fluid half a tile up a tile to either side it won't open (isunderwater pos ± {1 -0.5 0}: a shrug); else a kick
   * or a press, half and half, and it stands open 3 s (objaction: oeffnen_overload ... 3). */
  door: { side: 0.7, reach: 1.5, open: 3 },
  /** LavaControlerK: its four levels A..D at the start (reset: 2 1 3 2), 0 to 4; a level's height over its pump
   * (realheight: 1.5 8.5 15.5 25 30); its pumps and arrows the four nearest within 50; an arrow shows 4 s. */
  riddle: { start: [2, 1, 3, 2], heights: [1.5, 8.5, 15.5, 25, 30], range: 50, arrow: 4, top: 4, valve: 100 },
  /** LavaPumpeK, once a second: it pours 25 a tick (-vpf 25 -type lavawater, a tile over it) until the middle of
   * its level's row is under; its LavaStopperK (set_fstopper {-5 0} {5 0}) drains 35 a tick over the barrier. Its
   * height is 3 until told (obj_init). */
  pump: { pour: 25, drain: -35, half: 5, height: 3, volume: 10000 },
  /** Schalter_knopf_lava_5: the pump within 30 to 30, the anvil within 30 ready. */
  valve: { range: 30, height: 30 },
};

/** A flamethrower (FlammenwerferK): where its nozzle is, its side, its times; `on` while it burns, `t` seconds in. */
export interface Flamer {
  x: number;
  y: number;
  z: number;
  rot: number;
  dir: 1 | -1;
  on: number;
  off: number;
  active: boolean;
  t: number;
  /** Its flames out at the last look (set_particlesource), for the view. */
  lit?: true;
}

/** A lava pump (LavaPumpeK): its place, its height and the one before, the target row and its two stoppers' rows. */
export interface LavaPump {
  x: number;
  y: number;
  height: number;
  old: number;
  change: boolean;
  /** Its stoppers made (evt_timer0, a second after it). */
  ready?: true;
}

/** An arrow (Lava_DisplayK): pointing up or down for a while (switch), else at rest. */
export interface LavaArrow {
  x: number;
  y: number;
  z: number;
  dir?: "up" | "down";
  until?: number;
}

export interface Lava {
  flamers?: Flamer[];
  pumps?: LavaPump[];
  arrows?: LavaArrow[];
  /** The cathedral's riddle (LavaControlerK): its place, its levels A..D, the pumps and arrows it drives (indices,
   * the pumps farthest first: pump1 is its query's fourth), `off` once its valve shut it down. */
  riddle?: { x: number; y: number; levels: number[]; pumps?: number[]; arrows?: number[]; off?: true };
  /** The anvil (Amboss): its place, the lava it waits for (LavaReady), its switch (how a gnome is sent to work it),
   * Gleipnir forged on it. */
  anvil?: { x: number; y: number; z: number; rot: number; ready?: true; sw?: number; done?: true };
  /** Fenris and his hall (fenris.ts), its things (his jug, the bath's plug, the squeaky toy) and his bath's tub
   * (Fenris_Wanne: full, or let out with the plug pulled). */
  hall?: Hall;
  things?: Thing[];
  tub?: { x: number; y: number; z: number; full: boolean };
  /** The dimension gate (lav_450): its switch and place, those of the colony through it, `gone` once all are. */
  gate?: { sw: number; x: number; y: number; z: number; rot: number; through: Gnome[]; gone?: true };
  /** The dragon mother (lavastory.ts): the colony's ally once her baby or her egg came back (lav_175, 175b), a foe
   * once her telling is past without it. */
  mother?: "ally" | "foe";
  /** Her tile, where her collision boxes bar the way (lavastory.ts lavaBars). */
  motherAt?: number;
  /** The stone the hammer sticks in (lav_170 summons Lava_Hammer_Stein), until it is freed. */
  stone?: { x: number; y: number; z: number };
  /** The places of the triggers in Fenris's hall that tell him of the story (Trigger_Fenris_200a, _300a). */
  marks?: Record<string, { x: number; y: number }>;
}

/** Things of Fenris's hall (Lavawelt.tcl) a gnome works as it flips a switch (fenris.ts placeHallThing); the view draws
 * them from the rules' state. (Here, not in fenris.ts: this module's own table below is made from it as it loads, and
 * fenris.ts loads after it where the state's module comes first.) */
export const HALL_THINGS = new Set(["Fenris_Krug", "Fenris_Stoepsel", "Quietschewiggle"]);

/** The lava world's things the view draws from the rules' state (never also as the template's scenery). */
export const LAVA_DRAWN = new Set(["Lava_DisplayK", "Amboss", "FlammenwerferK", ...HALL_THINGS]);

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

// ---- what a template's objects become ----------------------------------------------------------------------------

/** The lava world's own things among a piece's objects (placeObjects): true when the object was one. */
export function placeLava(s: State, o: { cls: string; x: number; y: number; z?: number; rot?: number; tilt?: number[]; flame?: { dir: "left" | "right"; on: number; off: number }; height?: number }): boolean {
  const z = o.z ?? 0;
  if (o.cls === "FlammenwerferK") {
    const f = o.flame ?? { dir: "right", on: -1, off: 0 };
    (lavaOf(s).flamers ??= []).push({ x: o.x, y: o.y, z, rot: o.rot ?? 0, dir: f.dir === "left" ? -1 : 1, on: f.on, off: f.off, active: true, t: 0 });
  } else if (o.cls === "LavaPumpeK") addPump(s, o.x, o.y, o.height);
  else if (o.cls === "LavaControlerK") lavaOf(s).riddle = { x: o.x, y: o.y, levels: [...LAVA.riddle.start] };
  else if (o.cls === "Lava_DisplayK") (lavaOf(s).arrows ??= []).push({ x: o.x, y: o.y, z });
  else if (o.cls === "Amboss") {
    // (Its switch where a gnome works it from: 2 to its left, get_standoff_dist 3.)
    const sw = s.nextId++;
    const spot = anvilSpot(s, o.x, o.y);
    (s.switches ??= []).push({ id: sw, cls: "Amboss", at: spot, dx: 0.5, z, on: false, hall: true });
    lavaOf(s).anvil = { x: o.x, y: o.y, z, rot: o.rot ?? 0, sw };
  } else if (HALL_THINGS.has(o.cls)) placeHallThing(s, lavaOf(s), { cls: o.cls, x: o.x, y: o.y, z, rot: o.rot ?? 0, ...(o.tilt ? { tilt: o.tilt } : {}) });
  // His bath's tub (Fenris_Wanne: full from the start, evt_timer0 fullbath); scenery to the view.
  else if (o.cls === "Fenris_Wanne") lavaOf(s).tub = { x: o.x, y: o.y, z, full: true };
  // Where Fenris is told of the anvil and the fire ring (their triggers are set off from the story's, never by a gnome).
  else if (o.cls === "Trigger_Fenris_200a" || o.cls === "Trigger_Fenris_300a") (lavaOf(s).marks ??= {})[o.cls] = { x: o.x, y: o.y };
  // (The stopper the pumps make for themselves; one of the editor's own would be the same.)
  else if (o.cls === "LavaStopperK") return true;
  else return false;
  return true;
}

const lavaOf = (s: State): Lava => (s.story.lava ??= {});

/** A pump with its fill and its two stoppers' drains and barriers (sources and stoppers tagged with its index, never
 * taken out: the pipes' out-ends are found by their index among the sources). */
function addPump(s: State, x: number, y: number, height?: number) {
  const L = lavaOf(s);
  const k = (L.pumps ??= []).length;
  // (evt_timer0: the editor's height if it gives one over 0, else 3.)
  const h = height !== undefined && height > 0 ? height : LAVA.pump.height;
  L.pumps.push({ x, y, height: h, old: h, change: true });
  const w = (s.water ??= newWater());
  const bottom = tileAt(s, x, y - 1);
  if (bottom < 0) return;
  w.sources.push({ at: bottom, vpf: 0, volume: LAVA.pump.volume, height: null, medium: 4, pump: k });
  for (let n = 0; n < 2; n++) {
    w.sources.push({ at: bottom, vpf: 0, volume: LAVA.pump.volume, height: null, medium: 4, pump: k });
    w.stoppers.push({ x0: x - LAVA.pump.half, y0: -1, x1: x + LAVA.pump.half, y1: -1, perm: 0, pump: k });
  }
}

const tileAt = (s: State, x: number, y: number) => {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return tx >= 0 && ty >= 0 && tx < s.w && ty < s.h ? ty * s.w + tx : -1;
};

/** A pump's parts: its fill, and the new and the old stopper's drain and barrier. */
function partsOf(s: State, k: number): { fill?: FluidSource; drains: FluidSource[]; bars: FluidStopper[] } {
  const w = s.water;
  const mine = w?.sources.filter((f) => f.pump === k) ?? [];
  return { fill: mine[0], drains: mine.slice(1), bars: w?.stoppers.filter((b) => b.pump === k) ?? [] };
}

/**
 * The row whose middle a pump fills to (fullpos: its place `height` up, the row rounded off: hf2i). Its stopper
 * stands a row higher (freepos); ours bars the way between those two rows and drains the row over the bar
 * (-pos {0 -0.5 0}), so what stands higher than the level, after a lowering too, runs down to the drain.
 */
const levelRow = (p: LavaPump, h: number) => Math.floor(p.y - 0.5 - h);

/** set_height: a pump's level changed (the old stopper stays where it was while the lava goes down). */
export function setPumpHeight(s: State, k: number, h: number) {
  const p = s.story.lava?.pumps?.[k];
  if (!p) return;
  p.old = p.height;
  p.height = h;
  p.change = true;
}

/** A pump, once a second (LavaPumpeK update): its stoppers set where its level is, then poured or stopped. */
function pumpTick(s: State, k: number, p: LavaPump) {
  const { fill, drains, bars } = partsOf(s, k);
  if (!fill) return;
  const row = levelRow(p, p.height);
  if (p.change) {
    p.change = false;
    const put = (n: number, r: number) => {
      const d = drains[n];
      const b = bars[n];
      if (!d || !b) return;
      const at = tileAt(s, p.x, r - 1 + 0.5);
      if (at >= 0) (d.at = at), (d.vpf = LAVA.pump.drain), (d.volume = LAVA.pump.volume);
      b.y0 = b.y1 = r;
    };
    // (Raised, the old stopper goes up with the new; lowered, it stays a while where the new one was.)
    const was = bars[0]?.y0 ?? -1;
    put(1, p.height >= p.old || was < 0 ? row : was);
    put(0, row);
  }
  if (!underwater(s, p.x, row + 0.5)) (fill.vpf = LAVA.pump.pour), (fill.volume = LAVA.pump.volume);
  else fill.vpf = 0;
}

// ---- the cathedral's riddle ----------------------------------------------------------------------------------------

/** LavaControlerK evt_timer0_init: its four pumps and four arrows, the nearest within 50 (tried again till found). */
function riddleInit(s: State) {
  const L = lavaOf(s);
  const r = L.riddle;
  if (!r || r.pumps) return;
  const byDist = <T extends { x: number; y: number }>(list: T[] | undefined) =>
    (list ?? []).map((q, i) => [i, dist(q.x, q.y, r.x, r.y)] as const).filter(([, d]) => d <= LAVA.riddle.range).sort((a, b) => a[1] - b[1]).slice(0, 4);
  const pumps = byDist(L.pumps);
  const arrows = byDist(L.arrows);
  if (pumps.length < 4 || arrows.length < 4) return;
  // pump1 is the query's fourth (the farthest), pump4 its first; display1 its first.
  r.pumps = pumps.map(([i]) => i).reverse();
  r.arrows = arrows.map(([i]) => i);
  show(s);
}

/** show: each pump to its level's height, its arrow up or down where that changed it. */
function show(s: State) {
  const L = lavaOf(s);
  const r = L.riddle;
  if (!r?.pumps || !r.arrows) return;
  for (let i = 0; i < 4; i++) {
    const p = L.pumps?.[r.pumps[i]];
    if (!p) continue;
    const n = LAVA.riddle.heights[r.levels[i]];
    if (n !== p.height) arrow(s, r.arrows[i], n > p.height ? "up" : "down");
    setPumpHeight(s, r.pumps[i], n);
  }
}

/** Lava_DisplayK switch: up or down for 4 s, then at rest (timer_unset first: a new one starts the 4 s again). */
function arrow(s: State, k: number, dir: "up" | "down") {
  const a = s.story.lava?.arrows?.[k];
  if (a) (a.dir = dir), (a.until = s.tick + LAVA.riddle.arrow * TICKS_PER_S);
}

/**
 * A button of the riddle pressed (Schalter_knopf_lava_1..4: LavaControlerK press): 1 lowers A and raises C, 3 the
 * other way; 2 raises B and lowers D, 4 the other way; never past 0 or 4 on either side. Shut down, it does nothing.
 */
export function riddlePress(s: State, button: number) {
  const r = s.story.lava?.riddle;
  if (!r || r.off || !r.pumps) return;
  const [a, b, c, d] = r.levels;
  const top = LAVA.riddle.top;
  if (button === 1 && a > 0 && c < top) (r.levels[0] = a - 1), (r.levels[2] = c + 1);
  else if (button === 2 && b < top && d > 0) (r.levels[1] = b + 1), (r.levels[3] = d - 1);
  else if (button === 3 && a < top && c > 0) (r.levels[0] = a + 1), (r.levels[2] = c - 1);
  else if (button === 4 && d < top && b > 0) (r.levels[3] = d + 1), (r.levels[1] = b - 1);
  show(s);
}

/** The valve at the cathedral's top (Schalter_knopf_lava_6: LavaControlerK disable): every shaft down to the lowest,
 * its arrows down, the buttons dead from then on. */
function riddleOff(s: State, sw: Switch) {
  const L = lavaOf(s);
  const r = L.riddle;
  if (!r || !r.pumps || !r.arrows) return;
  const [sx, sy] = [(sw.at % s.w) + sw.dx, Math.floor(sw.at / s.w) + 1];
  if (dist(sx, sy, r.x, r.y) > LAVA.riddle.valve) return;
  r.off = true;
  const n = LAVA.riddle.heights[0];
  for (let i = 0; i < 4; i++) {
    arrow(s, r.arrows[i], "down");
    setPumpHeight(s, r.pumps[i], n);
  }
}

/** The valve over the anvil (Schalter_knopf_lava_5): its pump within 30 up to 30, the anvil within 30 ready. */
function anvilValve(s: State, sw: Switch) {
  const L = lavaOf(s);
  const [sx, sy] = [(sw.at % s.w) + sw.dx, Math.floor(sw.at / s.w) + 1];
  const k = (L.pumps ?? []).map((p, i) => [i, dist(p.x, p.y, sx, sy)] as const).filter(([, d]) => d <= LAVA.valve.range).sort((a, b) => a[1] - b[1])[0]?.[0];
  if (k === undefined) return;
  setPumpHeight(s, k, LAVA.valve.height);
  const a = L.anvil;
  if (!a || a.ready || dist(a.x, a.y, sx, sy) > LAVA.valve.range) return;
  // LavaReady: the anvil's lava (lava_amboss.standard), and the fog lifted a while over the column 17 under it (its
  // FogRemover's negative ranges: the whole box, fog.ts fogRemover).
  a.ready = true;
  storyFog(s, "Amboss.LavaReady", a.x, a.y);
}

/** A lava world switch flipped (rules.ts switch job): the riddle's buttons, its valve, the anvil's valve. */
export function lavaSwitch(s: State, sw: Switch) {
  const m = /^Schalter_knopf_lava_([1-6])$/.exec(sw.cls);
  if (!m) return;
  const n = Number(m[1]);
  // (Each springs back by itself: switchmode hold 0, the press then the release at once.)
  sw.on = false;
  if (n <= 4) riddlePress(s, n);
  else if (n === 5) anvilValve(s, sw);
  else riddleOff(s, sw);
}

// ---- the doors -----------------------------------------------------------------------------------------------------

/** A lava door's column and the row it stands on. */
const doorCol = (s: State, d: Door) => (d.at % s.w) + d.dx;
const doorRow = (s: State, d: Door) => Math.floor(d.at / s.w);

/** Whether fluid stands half a tile up a tile to either side of a lava door (oeffnen_overload: then it won't open). */
export function doorFlooded(s: State, d: Door): boolean {
  const y = doorRow(s, d) + 0.5;
  return underwater(s, doorCol(s, d) - 1, y) || underwater(s, doorCol(s, d) + 1, y);
}

/** A lava door opened by a gnome (oeffnen ... 3): open for 3 s, then it shuts itself (schliessen). */
export function openLavaDoor(s: State, d: Door) {
  d.open = true;
  d.until = s.tick + LAVA.door.open * TICKS_PER_S;
}

// ---- once a tick ---------------------------------------------------------------------------------------------------

/** The lava world's things, one tick: the arrows' while, Fenris and his hall, and once a second the flamethrowers, the
 * pumps, the riddle's start and the dimension gate's look for who is left. (Its doors shut on time with every door:
 * doors.ts doorsTick.) */
export function lavaTick(s: State, ev: Event[]) {
  const L = s.story.lava;
  if (!L) return;
  for (const a of L.arrows ?? []) if (a.until !== undefined && s.tick >= a.until) delete a.dir, delete a.until;
  hallTick(s, L, ev);
  if (s.tick % TICKS_PER_S) return;
  journeyCheck(s, L);
  riddleInit(s);
  L.pumps?.forEach((p, k) => pumpTick(s, k, p));
  for (const f of L.flamers ?? []) flamerTick(s, f);
}

/** A flamethrower, once a second (FlammenwerferK update): on for its time, off for its pause; burning unless quenched,
 * it takes 0.015 off each gnome in its flames (cloaked or not) and sets it alight. */
function flamerTick(s: State, f: Flamer) {
  f.t++;
  if (f.active ? f.on !== -1 && f.t > f.on : f.off !== -1 && f.t > f.off) (f.active = !f.active), (f.t = 0);
  if (!f.active || underwater(s, f.x + LAVA.flame.check, f.y)) return void delete f.lit;
  f.lit = true;
  const [x0, x1] = f.dir > 0 ? [f.x, f.x + LAVA.flame.reach] : [f.x - LAVA.flame.reach, f.x];
  for (const g of s.gnomes) {
    if (g.hp <= 0 || g.baby) continue;
    // A gnome's place is its feet (the middle of its row's floor: the engine's half a tile over the rules' floor).
    const gx = (g.at % s.w) + g.dx;
    const gy = Math.floor(g.at / s.w) + 1;
    if (gx < x0 || gx > x1 || gy < f.y || gy > f.y + LAVA.flame.down) continue;
    g.hp -= LAVA.flame.hurt;
    burn(s, g);
  }
}
